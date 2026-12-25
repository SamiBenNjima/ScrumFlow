CREATE TABLE stakeholders (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL,
    name text NOT NULL,
    type text NOT NULL CHECK (type IN ('CLIENT', 'SPONSOR')),
    email text NOT NULL,
    interest text NOT NULL,
    influence text NOT NULL,
    UNIQUE (project_id, email)
);
