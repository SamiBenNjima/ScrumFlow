package fr.scrumflow.artifacts;

import fr.scrumflow.common.SprintClos.Task;
import java.time.LocalDate;
import java.util.List;
import java.util.stream.Collectors;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class BoardController {
    private final JdbcClient db;
    private final RestClient planning;

    BoardController(JdbcClient db, @Value("${PLANNING_URL:http://localhost:8080}") String url) {
        this.db = db;
        this.planning = RestClient.create(url);
    }

    @PutMapping("/internal/sprints/{id}/board")
    @Transactional
    void create(@PathVariable UUID id, @RequestBody List<Story> stories) {
        int created = db.sql("INSERT INTO boards(sprint_id) VALUES (:id) ON CONFLICT DO NOTHING")
            .param("id", id).update();
        if (created == 0) return;
        addTasks(id, stories);
    }

    private void addTasks(UUID id, List<Story> stories) {
        for (Story story : stories) {
            db.sql("""
                INSERT INTO tasks (id, sprint_id, story_id, title, points)
                VALUES (:id, :sprint, :story, :title, :points)
                """).param("id", UUID.randomUUID()).param("sprint", id).param("story", story.id())
                .param("title", story.title()).param("points", story.points()).update();
        }
    }

    record Revision(List<Story> previous, List<Story> selected) {}

    @PatchMapping("/internal/sprints/{id}/board")
    @Transactional
    void revise(@PathVariable UUID id, @RequestBody Revision change) {
        boolean frozen = db.sql("SELECT frozen FROM boards WHERE sprint_id=:id FOR UPDATE")
            .param("id", id).query(Boolean.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (frozen) throw new ResponseStatusException(HttpStatus.CONFLICT);
        var existing = db.sql("SELECT story_id AS id, title, points FROM tasks WHERE sprint_id=:id")
            .param("id", id).query(Story.class).list();
        if (same(existing, change.selected())) return;
        if (!same(existing, change.previous())) throw new ResponseStatusException(HttpStatus.CONFLICT);
        for (Story story : existing) {
            if (change.selected().contains(story)) continue;
            int removed = db.sql("DELETE FROM tasks WHERE sprint_id=:id AND story_id=:story AND status='A_FAIRE' AND NOT EXISTS (SELECT 1 FROM subtasks WHERE task_id=tasks.id)")
                .param("id", id).param("story", story.id()).update();
            if (removed == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        addTasks(id, change.selected().stream().filter(s -> !existing.contains(s)).toList());
        db.sql("UPDATE boards SET revision=revision+1 WHERE sprint_id=:id").param("id", id).update();
    }

    private boolean same(List<Story> left, List<Story> right) {
        return left.size() == right.size() && left.containsAll(right);
    }

    @GetMapping("/internal/tasks/{id}/scope")
    UUID scope(@PathVariable UUID id) {
        return db.sql("SELECT sprint_id FROM tasks WHERE id=:id").param("id", id).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @GetMapping("/sprints/{id}/board")
    @Transactional
    Board board(@PathVariable UUID id, @RequestHeader("Authorization") String token) {
        var frozen = db.sql("SELECT frozen FROM boards WHERE sprint_id = :id")
            .param("id", id).query(Boolean.class).optional();
        if (frozen.isEmpty()) {
            // Les sprints créés avant le déploiement du Kanban ont déjà une sélection.
            var stories = planning.get().uri("/api/v1/sprints/{id}/selection", id)
                .header("Authorization", token).retrieve().body(Story[].class);
            if (stories == null || stories.length == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
            create(id, List.of(stories));
        }
        var state = db.sql("SELECT frozen, revision FROM boards WHERE sprint_id=:id FOR SHARE")
            .param("id", id).query(State.class).single();
        var subtasks = db.sql("""
            SELECT s.id, s.task_id, s.title, s.done FROM subtasks s JOIN tasks t ON t.id=s.task_id
            WHERE t.sprint_id=:id ORDER BY s.created_at, s.id
            """).param("id", id).query(Subtask.class).list().stream().collect(Collectors.groupingBy(Subtask::taskId));
        var tasks = db.sql("""
            SELECT id, title, points, status, priority, due_date, blocker FROM tasks
            WHERE sprint_id=:id ORDER BY points, id
            """).param("id", id).query(Item.class).list().stream()
            .map(t -> new Card(t.id(), t.title(), t.points(), t.status(), t.priority(), t.dueDate(),
                t.blocker(), subtasks.getOrDefault(t.id(), List.of()))).toList();
        return new Board(state.frozen(), state.revision(), tasks);
    }

    @PatchMapping("/tasks/{id}/status")
    @Transactional
    Item move(@PathVariable UUID id, @RequestBody Move move) {
        if (move.status() == null || !List.of("A_FAIRE", "EN_COURS", "EN_REVUE", "TERMINE").contains(move.status())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        touch(id);
        return db.sql("""
            UPDATE tasks SET status=:status WHERE id=:id RETURNING *
            """).param("status", move.status()).param("id", id).query(Item.class).single();
    }

    private void touch(UUID id) {
        int count = db.sql("""
            UPDATE boards SET revision=revision+1
            WHERE sprint_id=(SELECT sprint_id FROM tasks WHERE id=:id) AND NOT frozen
            """).param("id", id).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    record Details(String priority, LocalDate dueDate, String blocker) {}

    @PatchMapping("/tasks/{id}/details")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void details(@PathVariable UUID id, @RequestBody Details input) {
        if (!List.of("HAUTE", "NORMALE", "BASSE").contains(String.valueOf(input.priority()))
                || input.blocker() == null || input.blocker().length() > 500) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        touch(id);
        db.sql("UPDATE tasks SET priority=:priority, due_date=:due, blocker=:blocker WHERE id=:id")
            .param("id", id).param("priority", input.priority()).param("due", input.dueDate())
            .param("blocker", input.blocker().strip()).update();
    }

    record Draft(String title) {}
    record Completion(Boolean done) {}

    @PostMapping("/tasks/{id}/subtasks")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void add(@PathVariable UUID id, @RequestBody Draft draft) {
        if (draft.title() == null || draft.title().isBlank() || draft.title().length() > 200) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        touch(id);
        db.sql("INSERT INTO subtasks (id, task_id, title) VALUES (:sub, :id, :title)")
            .param("sub", UUID.randomUUID()).param("id", id).param("title", draft.title().strip()).update();
    }

    @PatchMapping("/tasks/{id}/subtasks/{sub}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void complete(@PathVariable UUID id, @PathVariable UUID sub, @RequestBody Completion input) {
        if (input.done() == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        touch(id);
        int count = db.sql("UPDATE subtasks SET done=:done WHERE task_id=:id AND id=:sub")
            .param("done", input.done()).param("id", id).param("sub", sub).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    @DeleteMapping("/tasks/{id}/subtasks/{sub}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void remove(@PathVariable UUID id, @PathVariable UUID sub) {
        touch(id);
        int count = db.sql("DELETE FROM subtasks WHERE task_id=:id AND id=:sub")
            .param("id", id).param("sub", sub).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    @PostMapping("/internal/sprints/{id}/freeze")
    @Transactional
    List<Task> freeze(@PathVariable UUID id, @RequestParam(required=false) Long revision) {
        int count = db.sql("""
            UPDATE boards SET frozen=true WHERE sprint_id=:id AND revision=COALESCE(:revision, revision)
            """).param("id", id).param("revision", revision).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
        db.sql("""
            INSERT INTO sprint_progress (sprint_id, day, committed, delivered)
            SELECT :id, CURRENT_DATE, sum(points), coalesce(sum(points) FILTER (WHERE status='TERMINE'),0)
            FROM tasks WHERE sprint_id=:id ON CONFLICT DO NOTHING
            """).param("id", id).update();
        return db.sql("""
            SELECT story_id, title, points, status FROM tasks WHERE sprint_id = :id ORDER BY points, id
            """).param("id", id).query(Task.class).list();
    }

    record Story(UUID id, String title, int points) {}
    record State(boolean frozen, long revision) {}
    record Subtask(UUID id, UUID taskId, String title, boolean done) {}
    record Item(UUID id, String title, int points, String status, String priority, LocalDate dueDate, String blocker) {}
    record Card(UUID id, String title, int points, String status, String priority, LocalDate dueDate,
                String blocker, List<Subtask> subtasks) {}
    record Board(boolean frozen, long revision, List<Card> tasks) {}
    record Move(String status) {}
}
