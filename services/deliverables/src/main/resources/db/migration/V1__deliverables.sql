CREATE TABLE deliverables (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL,
    sprint_id uuid NOT NULL,
    version text NOT NULL,
    description text NOT NULL,
    status text NOT NULL CHECK (status IN ('EN_ATTENTE', 'VALIDE')),
    submitted_by text NOT NULL,
    submitted_at timestamptz NOT NULL DEFAULT now(),
    approved_by text,
    approved_at timestamptz,
    UNIQUE (project_id, version)
);
