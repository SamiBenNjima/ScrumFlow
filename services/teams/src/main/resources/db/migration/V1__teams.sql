CREATE TABLE teams (
    id uuid PRIMARY KEY,
    name text NOT NULL
);
CREATE TABLE members (
    team_id uuid REFERENCES teams(id),
    user_id uuid NOT NULL,
    name text NOT NULL,
    role text NOT NULL,
    availability_percent integer NOT NULL CHECK (availability_percent BETWEEN 0 AND 100),
    PRIMARY KEY (team_id, user_id)
);
