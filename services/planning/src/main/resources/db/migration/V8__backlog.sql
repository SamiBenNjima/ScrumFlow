ALTER TABLE stories ADD COLUMN description text NOT NULL DEFAULT '',
    ADD COLUMN criteria text NOT NULL DEFAULT '',
    ADD COLUMN epic text NOT NULL DEFAULT '',
    ADD COLUMN owner_id uuid,
    ADD COLUMN urgency text NOT NULL DEFAULT 'NORMALE' CHECK (urgency IN ('HAUTE','NORMALE','BASSE')),
    ADD COLUMN archived boolean NOT NULL DEFAULT false;

CREATE VIEW backlog_items AS
SELECT s.*, EXISTS (
    SELECT 1 FROM sprint_closures c
    JOIN sprints sp ON sp.id=c.sprint_id AND sp.project_id=s.project_id
    CROSS JOIN LATERAL jsonb_array_elements(c.payload::jsonb -> 'tasks') task
    WHERE task ->> 'storyId' = s.id::text AND task ->> 'status' = 'TERMINE'
) AS delivered
FROM stories s;

CREATE TABLE sprint_changes (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sprint_id uuid NOT NULL REFERENCES sprints(id),
    reason text NOT NULL,
    author text NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now()
);
