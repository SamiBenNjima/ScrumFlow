CREATE TABLE publication_events (
    delivery_id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES projects(id),
    milestone_id uuid REFERENCES milestones(id),
    milestone_title text,
    published_at timestamptz NOT NULL DEFAULT now(),
    author text NOT NULL
);
