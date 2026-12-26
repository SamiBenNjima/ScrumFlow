package fr.scrumflow.artifacts;

import fr.scrumflow.common.SprintClos.Task;
import java.util.List;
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
            int removed = db.sql("DELETE FROM tasks WHERE sprint_id=:id AND story_id=:story AND status='A_FAIRE'")
                .param("id", id).param("story", story.id()).update();
            if (removed == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        addTasks(id, change.selected().stream().filter(s -> !existing.contains(s)).toList());
    }

    private boolean same(List<Story> left, List<Story> right) {
        return left.size() == right.size() && left.containsAll(right);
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
        var tasks = db.sql("""
            SELECT id, title, points, status FROM tasks WHERE sprint_id = :id ORDER BY points, id
            """).param("id", id).query(Card.class).list();
        return new Board(frozen.orElse(false), tasks);
    }

    @PatchMapping("/tasks/{id}/status")
    @Transactional
    Card move(@PathVariable UUID id, @RequestBody Move move) {
        if (move.status() == null || !List.of("A_FAIRE", "EN_COURS", "EN_REVUE", "TERMINE").contains(move.status())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        boolean frozen = db.sql("""
            SELECT b.frozen FROM boards b JOIN tasks t ON t.sprint_id = b.sprint_id
            WHERE t.id = :id FOR UPDATE OF b
            """).param("id", id).query(Boolean.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (frozen) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return db.sql("""
            UPDATE tasks SET status = :status WHERE id = :id RETURNING id, title, points, status
            """).param("status", move.status()).param("id", id).query(Card.class).single();
    }

    @PostMapping("/internal/sprints/{id}/freeze")
    @Transactional
    List<Task> freeze(@PathVariable UUID id) {
        int count = db.sql("UPDATE boards SET frozen = true WHERE sprint_id = :id")
            .param("id", id).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return db.sql("""
            SELECT story_id, title, points, status FROM tasks WHERE sprint_id = :id ORDER BY points, id
            """).param("id", id).query(Task.class).list();
    }

    record Story(UUID id, String title, int points) {}
    record Card(UUID id, String title, int points, String status) {}
    record Board(boolean frozen, List<Card> tasks) {}
    record Move(String status) {}
}
