CREATE TABLE sprint_progress (
    sprint_id uuid NOT NULL REFERENCES boards(sprint_id),
    day date NOT NULL,
    committed integer NOT NULL,
    delivered integer NOT NULL,
    PRIMARY KEY (sprint_id, day)
);

CREATE TABLE task_obstacles (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    sprint_id uuid NOT NULL REFERENCES boards(sprint_id),
    task_id uuid NOT NULL,
    title text NOT NULL,
    description text NOT NULL,
    raised_on date NOT NULL DEFAULT CURRENT_DATE,
    resolved_on date
);

INSERT INTO sprint_progress (sprint_id, day, committed, delivered)
SELECT t.sprint_id, CURRENT_DATE, sum(t.points), coalesce(sum(t.points) FILTER (WHERE t.status='TERMINE'),0)
FROM tasks t JOIN boards b ON b.sprint_id=t.sprint_id
WHERE NOT b.frozen GROUP BY t.sprint_id;

INSERT INTO task_obstacles (sprint_id, task_id, title, description)
SELECT sprint_id, id, title, blocker FROM tasks WHERE blocker <> '';

CREATE INDEX obstacle_sprint ON task_obstacles(sprint_id, raised_on);
CREATE UNIQUE INDEX open_obstacle ON task_obstacles(task_id) WHERE resolved_on IS NULL;

CREATE FUNCTION record_progress() RETURNS trigger LANGUAGE plpgsql AS $function$
DECLARE
    sprint uuid := coalesce(NEW.sprint_id, OLD.sprint_id);
BEGIN
    INSERT INTO sprint_progress (sprint_id, day, committed, delivered)
    SELECT sprint, CURRENT_DATE, coalesce(sum(points),0), coalesce(sum(points) FILTER (WHERE status='TERMINE'),0)
    FROM tasks WHERE sprint_id=sprint
    ON CONFLICT (sprint_id, day) DO UPDATE SET committed=excluded.committed, delivered=excluded.delivered;
    RETURN NULL;
END;
$function$;

CREATE TRIGGER task_progress AFTER INSERT OR DELETE OR UPDATE OF status, points ON tasks
FOR EACH ROW EXECUTE FUNCTION record_progress();

CREATE FUNCTION record_obstacle() RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.blocker = NEW.blocker THEN RETURN NULL; END IF;
    IF TG_OP <> 'INSERT' THEN
        UPDATE task_obstacles SET resolved_on=CURRENT_DATE WHERE task_id=OLD.id AND resolved_on IS NULL;
    END IF;
    IF TG_OP <> 'DELETE' AND NEW.blocker <> '' THEN
        INSERT INTO task_obstacles (sprint_id, task_id, title, description)
        VALUES (NEW.sprint_id, NEW.id, NEW.title, NEW.blocker);
    END IF;
    RETURN NULL;
END;
$function$;

CREATE TRIGGER task_blocker AFTER INSERT OR DELETE OR UPDATE OF blocker ON tasks
FOR EACH ROW EXECUTE FUNCTION record_obstacle();
