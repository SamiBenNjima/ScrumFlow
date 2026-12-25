CREATE TABLE sprint_closures (
    sprint_id uuid PRIMARY KEY REFERENCES sprints(id),
    payload text NOT NULL,
    published_at timestamptz
);
