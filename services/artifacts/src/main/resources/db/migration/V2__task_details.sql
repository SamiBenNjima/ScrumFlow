ALTER TABLE boards ADD COLUMN revision bigint NOT NULL DEFAULT 0;
ALTER TABLE tasks ADD COLUMN priority text NOT NULL DEFAULT 'NORMALE'
    CHECK (priority IN ('HAUTE', 'NORMALE', 'BASSE')),
    ADD COLUMN due_date date,
    ADD COLUMN blocker text NOT NULL DEFAULT '';

CREATE TABLE subtasks (
    id uuid PRIMARY KEY,
    task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    title text NOT NULL,
    done boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subtasks_by_task ON subtasks(task_id, created_at);
