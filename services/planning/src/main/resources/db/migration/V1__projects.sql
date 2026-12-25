CREATE TABLE projects (
    id uuid PRIMARY KEY,
    name text NOT NULL,
    description text NOT NULL,
    status text NOT NULL CHECK (status IN ('INITIALISE', 'ACTIF', 'TERMINE')),
    team_id uuid NOT NULL
);
