CREATE TABLE team_messages (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    team_id uuid NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    author text NOT NULL,
    role text NOT NULL,
    body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
    sent_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX team_messages_history ON team_messages(team_id, id DESC);
