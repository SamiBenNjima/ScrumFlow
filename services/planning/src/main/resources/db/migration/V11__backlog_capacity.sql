ALTER TABLE projects ADD COLUMN backlog_capacity integer NOT NULL DEFAULT 20 CHECK (backlog_capacity > 0);

UPDATE projects p SET backlog_capacity = GREATEST(p.backlog_capacity, totals.points)
FROM (
    SELECT project_id, SUM(points) AS points
    FROM backlog_items WHERE NOT archived AND NOT delivered
    GROUP BY project_id
) totals WHERE totals.project_id = p.id;
