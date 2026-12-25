CREATE TABLE milestones (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES projects(id),
    title text NOT NULL,
    due_date date NOT NULL,
    completed boolean NOT NULL DEFAULT false
);
CREATE INDEX milestones_project_due ON milestones(project_id, due_date);
CREATE TABLE project_activity (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES projects(id),
    label text NOT NULL,
    author text NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_project_recent ON project_activity(project_id, occurred_at DESC, id DESC);
