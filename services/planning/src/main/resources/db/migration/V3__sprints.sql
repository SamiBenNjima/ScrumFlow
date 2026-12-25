CREATE TABLE stories (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES projects(id),
    title text NOT NULL,
    points integer NOT NULL CHECK (points > 0),
    priority integer NOT NULL,
    UNIQUE (project_id, priority)
);
CREATE TABLE sprints (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES projects(id),
    goal text NOT NULL,
    start_date date NOT NULL,
    end_date date NOT NULL CHECK (end_date >= start_date),
    capacity integer NOT NULL CHECK (capacity > 0),
    status text NOT NULL CHECK (status IN ('ACTIF', 'TERMINE'))
);
CREATE UNIQUE INDEX one_active_sprint ON sprints(project_id) WHERE status = 'ACTIF';
CREATE TABLE sprint_stories (
    sprint_id uuid REFERENCES sprints(id),
    story_id uuid REFERENCES stories(id),
    points integer NOT NULL CHECK (points > 0),
    PRIMARY KEY (sprint_id, story_id)
);
