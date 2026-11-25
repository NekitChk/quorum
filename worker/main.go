package main

import (
    "encoding/json"
    "fmt"
    "io"
    "log"
    "os"
)

type Event struct {
	Type       string `json:"type"`
	Version    int    `json:"version"`
	ResponseID string `json:"responseId"`
	SurveyID   string `json:"surveyId"`
}

func main() {
    decoder := json.NewDecoder(os.Stdin)
    for {
        var event Event
        err := decoder.Decode(&event)
        if err == io.EOF { return }
        if err != nil { log.Fatal(err) }
        // TODO: read these from the survey.responses topic.
        fmt.Println(event.Type, event.ResponseID, event.SurveyID)
    }
}
