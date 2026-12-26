CREATE TABLE retrospectives (
    sprint_id uuid PRIMARY KEY,
    notes text NOT NULL DEFAULT '',
    author text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE next_actions (
    id uuid PRIMARY KEY,
    sprint_id uuid NOT NULL REFERENCES retrospectives(sprint_id),
    title text NOT NULL,
    done boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX actions_by_sprint ON next_actions(sprint_id, created_at);
