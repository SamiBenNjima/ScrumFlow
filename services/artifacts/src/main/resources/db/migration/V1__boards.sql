CREATE TABLE boards (
    sprint_id uuid PRIMARY KEY,
    frozen boolean NOT NULL DEFAULT false
);
CREATE TABLE tasks (
    id uuid PRIMARY KEY,
    sprint_id uuid NOT NULL REFERENCES boards(sprint_id),
    story_id uuid NOT NULL,
    title text NOT NULL,
    points integer NOT NULL,
    status text NOT NULL DEFAULT 'A_FAIRE' CHECK (status IN ('A_FAIRE','EN_COURS','EN_REVUE','TERMINE')),
    UNIQUE (sprint_id, story_id)
);
CREATE TABLE increments (
    sprint_id uuid PRIMARY KEY REFERENCES boards(sprint_id),
    payload text NOT NULL
);
