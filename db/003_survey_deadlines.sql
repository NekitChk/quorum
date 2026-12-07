ALTER TABLE surveys ADD COLUMN closes_at timestamptz;

CREATE INDEX surveys_open_deadlines ON surveys(closes_at)
    WHERE status = 'open' AND closes_at IS NOT NULL;
