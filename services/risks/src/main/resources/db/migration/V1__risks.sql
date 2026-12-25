CREATE TABLE risks (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL,
    description text NOT NULL,
    probability integer NOT NULL CHECK (probability BETWEEN 1 AND 5),
    impact integer NOT NULL CHECK (impact BETWEEN 1 AND 5),
    score integer GENERATED ALWAYS AS (probability * impact) STORED
);
