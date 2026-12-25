package fr.scrumflow.planning;

import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}")
class SprintController {
    private final JdbcClient db;
    private final BoardClient boards;

    SprintController(JdbcClient db, BoardClient boards) {
        this.db = db;
        this.boards = boards;
    }

    @GetMapping("/stories")
    @Transactional(readOnly = true)
    Backlog backlog(@PathVariable UUID projectId) {
        if (db.sql("SELECT id FROM projects WHERE id = :id").param("id", projectId)
                .query(UUID.class).optional().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        var stories = db.sql("""
            SELECT id, title, points FROM stories WHERE project_id = :project
            AND NOT EXISTS (
                SELECT 1 FROM sprint_closures c
                CROSS JOIN LATERAL jsonb_array_elements(c.payload::jsonb -> 'tasks') task
                WHERE task ->> 'storyId' = stories.id::text AND task ->> 'status' = 'TERMINE'
            ) ORDER BY priority
            """).param("project", projectId).query(Story.class).list();
        var closed = db.sql("""
            SELECT id, goal, start_date, end_date, capacity FROM sprints
            WHERE project_id = :project AND status = 'TERMINE' ORDER BY end_date DESC, id
            """).param("project", projectId).query(Details.class).list();
        return new Backlog(stories, activeSprint(projectId), closed);
    }

    private Sprint activeSprint(UUID projectId) {
        var active = db.sql("""
            SELECT id, goal, start_date, end_date, capacity FROM sprints
            WHERE project_id = :project AND status = 'ACTIF'
            """).param("project", projectId).query(Details.class).optional();
        if (active.isEmpty()) return null;
        var details = active.get();
        return new Sprint(details, selection(details.id()));
    }

    List<Story> selection(UUID sprintId) {
        return db.sql("""
            SELECT s.id, s.title, ss.points FROM sprint_stories ss
            JOIN stories s ON s.id = ss.story_id
            WHERE ss.sprint_id = :sprint ORDER BY s.priority
            """).param("sprint", sprintId).query(Story.class).list();
    }

    @PostMapping("/stories")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Story addStory(@PathVariable UUID projectId, @RequestBody Estimate input,
                   @org.springframework.security.core.annotation.AuthenticationPrincipal org.springframework.security.oauth2.jwt.Jwt user) {
        if (input.title() == null || input.title().isBlank() || input.title().length() > 200
                || input.points() == null || input.points() < 1 || input.points() > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        db.sql("SELECT id FROM projects WHERE id=:id AND status='ACTIF' AND NOT archived FOR UPDATE")
            .param("id", projectId).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        TimelineController.record(db, projectId, "Story ajoutée · " + input.title().strip(), user);
        return db.sql("""
            INSERT INTO stories (id, project_id, title, points, priority)
            SELECT :id, :project, :title, :points, COALESCE(MAX(priority),0)+1
            FROM stories WHERE project_id = :project RETURNING id, title, points
            """).param("project", projectId).param("id", UUID.randomUUID())
            .param("title", input.title().strip()).param("points", input.points()).query(Story.class).single();
    }

    record Estimate(String title, Integer points) {}

    @PostMapping("/sprints")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Sprint start(@PathVariable UUID projectId, @RequestBody Plan plan,
                 @RequestHeader("Authorization") String token,
                 @org.springframework.security.core.annotation.AuthenticationPrincipal org.springframework.security.oauth2.jwt.Jwt user) {
        if (plan.goal() == null || plan.goal().isBlank() || plan.goal().length() > 250
                || plan.startDate() == null || plan.endDate() == null || plan.endDate().isBefore(plan.startDate())
                || plan.capacity() == null || plan.capacity() <= 0
                || plan.storyIds() == null || plan.storyIds().isEmpty()
                || plan.storyIds().stream().anyMatch(id -> id == null)
                || new HashSet<>(plan.storyIds()).size() != plan.storyIds().size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        // Serialise les démarrages concurrents pour ce projet.
        String status = db.sql("SELECT status FROM projects WHERE id = :id AND NOT archived FOR UPDATE")
            .param("id", projectId).query(String.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!status.equals("ACTIF") || activeSprint(projectId) != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        var selected = db.sql("""
            SELECT id, title, points FROM stories
            WHERE project_id = :project AND id IN (:ids) ORDER BY priority
            """).param("project", projectId).param("ids", plan.storyIds()).query(Story.class).list();
        if (selected.size() != plan.storyIds().size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        long points = selected.stream().mapToLong(Story::points).sum();
        if (points > plan.capacity()) {
            throw new CapacityExceeded(points, plan.capacity());
        }
        var details = new Details(UUID.randomUUID(), plan.goal().strip(),
            plan.startDate(), plan.endDate(), plan.capacity());
        db.sql("""
            INSERT INTO sprints (id, project_id, goal, start_date, end_date, capacity, status)
            VALUES (:id, :project, :goal, :startDate, :endDate, :capacity, 'ACTIF')
            """).param("project", projectId).param("id", details.id()).param("goal", details.goal())
            .param("startDate", details.startDate()).param("endDate", details.endDate())
            .param("capacity", details.capacity()).update();
        for (Story story : selected) {
            db.sql("INSERT INTO sprint_stories VALUES (:sprint, :story, :points)")
                .param("sprint", details.id()).param("story", story.id()).param("points", story.points()).update();
        }
        TimelineController.record(db, projectId, "Sprint démarré · " + details.goal(), user);
        boards.create(details.id(), selected, token);
        return new Sprint(details, selected);
    }

    @ExceptionHandler(CapacityExceeded.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    CapacityError capacityExceeded(CapacityExceeded error) {
        return new CapacityError("CAPACITY_EXCEEDED", error.points, error.capacity);
    }

    static class CapacityExceeded extends RuntimeException {
        final long points;
        final int capacity;
        CapacityExceeded(long points, int capacity) {
            this.points = points;
            this.capacity = capacity;
        }
    }

    record CapacityError(String code, long points, int capacity) {}
    record Plan(String goal, LocalDate startDate, LocalDate endDate, Integer capacity, List<UUID> storyIds) {}
    record Story(UUID id, String title, int points) {}
    record Details(UUID id, String goal, LocalDate startDate, LocalDate endDate, int capacity) {}
    record Sprint(Details details, List<Story> stories) {}
    record Backlog(List<Story> stories, Sprint activeSprint, List<Details> closedSprints) {}
}
