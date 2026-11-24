CREATE TABLE surveys (
    id uuid PRIMARY KEY,
    owner_key text NOT NULL,
    title text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
    description text NOT NULL DEFAULT '',
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','closed')),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX surveys_owner_created ON surveys(owner_key, created_at DESC);
CREATE TABLE questions (
    survey_id uuid REFERENCES surveys ON DELETE CASCADE,
    id smallint CHECK (id > 0),
    title text NOT NULL,
    PRIMARY KEY (survey_id, id)
);
CREATE TABLE options (
    survey_id uuid NOT NULL,
    question_id smallint NOT NULL,
    id smallint CHECK (id > 0),
    label text NOT NULL,
    PRIMARY KEY (survey_id, question_id, id),
    FOREIGN KEY (survey_id, question_id) REFERENCES questions ON DELETE CASCADE
);
CREATE TABLE responses (
    id uuid PRIMARY KEY,
    survey_id uuid NOT NULL REFERENCES surveys ON DELETE CASCADE,
    voter_key text NOT NULL,
    submitted_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz,
    UNIQUE (survey_id, voter_key),
    UNIQUE (survey_id, id)
);

CREATE INDEX responses_pending ON responses(submitted_at) WHERE published_at IS NULL;
CREATE TABLE answers (
    survey_id uuid NOT NULL,
    response_id uuid NOT NULL,
    question_id smallint NOT NULL,
    option_id smallint NOT NULL,
    PRIMARY KEY (response_id, question_id),
    FOREIGN KEY (survey_id, response_id) REFERENCES responses(survey_id, id) ON DELETE CASCADE,
    FOREIGN KEY (survey_id, question_id, option_id) REFERENCES options ON DELETE CASCADE
);

CREATE TABLE counted_responses (
    response_id uuid PRIMARY KEY REFERENCES responses ON DELETE CASCADE
);
CREATE TABLE option_totals (
    survey_id uuid NOT NULL,
    question_id smallint NOT NULL,
    option_id smallint NOT NULL,
    votes integer NOT NULL CHECK (votes >= 0),
    PRIMARY KEY (survey_id, question_id, option_id),
    FOREIGN KEY (survey_id, question_id, option_id) REFERENCES options ON DELETE CASCADE
);
