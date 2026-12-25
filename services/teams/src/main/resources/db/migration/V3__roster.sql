ALTER TABLE members ADD COLUMN subject text, ADD COLUMN account text, ADD UNIQUE (team_id, subject);

CREATE TABLE absences (
    id uuid PRIMARY KEY,
    team_id uuid NOT NULL,
    user_id uuid NOT NULL,
    starts date NOT NULL,
    ends date NOT NULL CHECK (ends >= starts),
    FOREIGN KEY (team_id, user_id) REFERENCES members ON DELETE CASCADE
);

CREATE TABLE assignments (
    team_id uuid NOT NULL,
    task_id uuid NOT NULL,
    user_id uuid NOT NULL,
    PRIMARY KEY (team_id, task_id),
    FOREIGN KEY (team_id, user_id) REFERENCES members
);
