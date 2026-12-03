CREATE TABLE users (
    id uuid PRIMARY KEY,
    login text NOT NULL UNIQUE,
    password_salt text NOT NULL,
    password_hash text NOT NULL
);

CREATE TABLE sessions (
    token_hash text PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_expiry ON sessions(expires_at);


ALTER TABLE surveys
    ALTER COLUMN owner_key DROP NOT NULL,
    ADD COLUMN owner_id uuid REFERENCES users,
    ADD CONSTRAINT surveys_one_owner CHECK ((owner_key IS NULL) <> (owner_id IS NULL)),
    ADD COLUMN response_access text NOT NULL DEFAULT 'anyone'
        CHECK (response_access IN ('anyone', 'signed_in'));
CREATE INDEX surveys_account_created ON surveys(owner_id, created_at DESC);
