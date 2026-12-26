ALTER TABLE deliverables ADD COLUMN previous_id uuid REFERENCES deliverables(id),
    ADD COLUMN link text,
    ADD COLUMN filename text,
    ADD COLUMN content_type text,
    ADD COLUMN byte_size integer,
    ADD COLUMN published_by text,
    ADD COLUMN published_at timestamptz,
    ADD COLUMN milestone_id uuid,
    ADD COLUMN milestone_title text,
    ADD CONSTRAINT one_replacement UNIQUE (previous_id),
    ADD CONSTRAINT publication_valid CHECK (published_at IS NULL OR status='VALIDE'),
    ADD CONSTRAINT single_source CHECK (link IS NULL OR filename IS NULL);

CREATE TABLE delivery_files (
    delivery_id uuid PRIMARY KEY REFERENCES deliverables(id),
    contents bytea NOT NULL
);
CREATE INDEX deliveries_by_project ON deliverables(project_id, submitted_at DESC);
