package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"regexp"
	"strings"
	"syscall"
	"time"

	_ "github.com/lib/pq"
	"github.com/segmentio/kafka-go"
)

type Event struct {
	Type       string `json:"type"`
	Version    int    `json:"version"`
	ResponseID string `json:"responseId"`
	SurveyID   string `json:"surveyId"`
}

var uuid = regexp.MustCompile(`(?i)^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}
func valid(event Event) bool {
    return event.Type == "response.submitted" && event.Version == 1 &&
        uuid.MatchString(event.ResponseID) && uuid.MatchString(event.SurveyID)
}


func count(ctx context.Context, db *sql.DB, event Event) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()

	var id string
	err = tx.QueryRowContext(ctx, `INSERT INTO counted_responses(response_id)
		SELECT id FROM responses WHERE id=$1 AND survey_id=$2
		ON CONFLICT DO NOTHING RETURNING response_id`, event.ResponseID, event.SurveyID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		log.Printf("The event has already been recorded or the form is missing: %s", event.ResponseID)
		return nil
	}
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO option_totals(survey_id,question_id,option_id,votes)
		SELECT survey_id,question_id,option_id,1 FROM answers WHERE response_id=$1 ORDER BY question_id
		ON CONFLICT (survey_id,question_id,option_id) DO UPDATE SET votes=option_totals.votes+1`, id)
	if err != nil {
		return err
	}
	if err = tx.Commit(); err != nil {
		return err
	}
	log.Printf("Form recorded %s, survey %s", id, event.SurveyID)
	return nil
}

func retry(ctx context.Context, operation func() error) error {
	for {
		err := operation()
		if err == nil {
			return nil
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		log.Printf("Retry in 2 sec: %v", err)
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(2 * time.Second):
		}
	}
}

func closeExpiredSurveys(ctx context.Context, db *sql.DB) (int64, error) {
	queryCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	result, err := db.ExecContext(queryCtx, `UPDATE surveys SET status='closed'
		WHERE status='open' AND closes_at<=statement_timestamp()`)
	if err != nil {
		return 0, err
	}
	return result.RowsAffected()
}

func watchSurveyDeadlines(ctx context.Context, db *sql.DB) {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for ctx.Err() == nil {
		closed, err := closeExpiredSurveys(ctx, db)
		if err != nil && ctx.Err() == nil {
			log.Printf("Survey schedule validation error: %v", err)
		} else if closed > 0 {
			log.Printf("Surveys closed due to expiration: %d", closed)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func run(ctx context.Context) error {
	db, err := sql.Open("postgres", os.Getenv("DATABASE_URL"))
	if err != nil {
		return err
	}
	defer db.Close()
	if err := retry(ctx, func() error { return db.PingContext(ctx) }); err != nil {
		return err
	}
	deadlineCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	go watchSurveyDeadlines(deadlineCtx, db)

	reader := kafka.NewReader(kafka.ReaderConfig{
		Brokers: strings.Split(env("KAFKA_BROKERS", "localhost:9092"), ","),
		Topic:   env("KAFKA_TOPIC", "survey.responses"), GroupID: "survey-results-v1",
		MinBytes: 1, MaxBytes: 1e6, MaxWait: 350 * time.Millisecond,
		StartOffset: kafka.FirstOffset,
	})
	defer reader.Close()
	log.Println("Waiting for voets events...")
	for ctx.Err() == nil {
		var m kafka.Message
		if err := retry(ctx, func() error {
			var e error
			m, e = reader.FetchMessage(ctx)
			return e
		}); err != nil {
			return err
		}
		var event Event
		if err := json.Unmarshal(m.Value, &event); err != nil || !valid(event) {
			log.Printf("Skipped invalid event: partition=%d offset=%d", m.Partition, m.Offset)
		} else if err := retry(ctx, func() error { return count(ctx, db, event) }); err != nil {
			return err
		}
		if err := retry(ctx, func() error { return reader.CommitMessages(ctx, m) }); err != nil {
			return err
		}
	}
	return ctx.Err()
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx); err != nil && !errors.Is(err, context.Canceled) {
		log.Fatal(fmt.Errorf("results service: %w", err))
	}
}
