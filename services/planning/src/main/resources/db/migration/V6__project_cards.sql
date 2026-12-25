ALTER TABLE projects
    ADD COLUMN subtitle text NOT NULL DEFAULT '',
    ADD COLUMN start_date date,
    ADD COLUMN end_date date,
    ADD COLUMN cover text,
    ADD COLUMN archived boolean NOT NULL DEFAULT false,
    ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
    ADD CHECK (end_date >= start_date);
