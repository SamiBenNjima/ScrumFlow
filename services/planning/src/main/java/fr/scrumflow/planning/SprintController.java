package fr.scrumflow.planning;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}")
class SprintController {
    private final JdbcClient db;
    private final BoardClient boards;
    private final StoryWriter writer;

    SprintController(JdbcClient db, BoardClient boards, StoryWriter writer) {
        this.db = db;
        this.boards = boards;
        this.writer = writer;
    }

    @GetMapping("/stories")
    @Transactional(readOnly = true)
    Backlog backlog(@PathVariable UUID projectId) {
        int limit = db.sql("SELECT backlog_capacity FROM projects WHERE id=:id")
            .param("id", projectId).query(Integer.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        var items = db.sql("SELECT * FROM backlog_items WHERE project_id=:project ORDER BY priority")
            .param("project", projectId).query(Story.class).list();
        var stories = items.stream().filter(s -> !s.archived() && !s.delivered()).toList();
        var closed = db.sql("""
            SELECT id, goal, start_date, end_date, capacity FROM sprints
            WHERE project_id = :project AND status = 'TERMINE' ORDER BY end_date DESC, id
            """).param("project", projectId).query(Details.class).list();
        var changes = db.sql("""
            SELECT reason, author, changed_at FROM sprint_changes c JOIN sprints s ON s.id=c.sprint_id
            WHERE s.project_id=:project AND s.status='ACTIF' ORDER BY c.id DESC
            """).param("project", projectId).query(Change.class).list();
        return new Backlog(stories, activeSprint(projectId), closed, items, changes, limit);
    }

    record BacklogLimit(Integer capacity) {}

    @PatchMapping("/backlog/capacity")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void changeBacklogLimit(@PathVariable UUID projectId, @RequestBody BacklogLimit limit,
                            @AuthenticationPrincipal Jwt user) {
        writer.lock(projectId);
        Integer capacity = limit.capacity();
        if (capacity == null || capacity < 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        writer.checkLimit(projectId, capacity, 0);
        db.sql("UPDATE projects SET backlog_capacity=:capacity WHERE id=:project")
            .param("capacity", capacity).param("project", projectId).update();
        TimelineController.record(db, projectId, "Capacité du backlog · " + capacity + " points", user);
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
            SELECT s.id, s.title, ss.points, s.description, s.criteria, s.epic, s.owner_id, s.urgency, s.priority, s.archived, false AS delivered FROM sprint_stories ss
            JOIN stories s ON s.id = ss.story_id
            WHERE ss.sprint_id = :sprint ORDER BY s.priority
            """).param("sprint", sprintId).query(Story.class).list();
    }

    @PostMapping("/sprints")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Sprint start(@PathVariable UUID projectId, @RequestBody Plan plan,
                 @RequestHeader("Authorization") String token,
                 @org.springframework.security.core.annotation.AuthenticationPrincipal org.springframework.security.oauth2.jwt.Jwt user) {
        validate(plan);
        String status = lockProject(projectId);
        if (!status.equals("ACTIF") || activeSprint(projectId) != null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        var selected = selected(projectId, plan.storyIds(), plan.capacity());
        var details = new Details(UUID.randomUUID(), plan.goal().strip(),
            plan.startDate(), plan.endDate(), plan.capacity());
        db.sql("""
            INSERT INTO sprints (id, project_id, goal, start_date, end_date, capacity, status)
            VALUES (:id, :project, :goal, :startDate, :endDate, :capacity, 'ACTIF')
            """).param("project", projectId).param("id", details.id()).param("goal", details.goal())
            .param("startDate", details.startDate()).param("endDate", details.endDate())
            .param("capacity", details.capacity()).update();
        saveSelection(details.id(), selected);
        TimelineController.record(db, projectId, "Sprint démarré · " + details.goal(), user);
        boards.create(details.id(), selected, token);
        return new Sprint(details, selected);
    }

    private void validate(Plan plan) {
        if (plan.goal() == null || plan.goal().isBlank() || plan.goal().length() > 250
                || plan.startDate() == null || plan.endDate() == null || plan.endDate().isBefore(plan.startDate())
                || plan.capacity() == null || plan.capacity() <= 0
                || plan.storyIds() == null || plan.storyIds().isEmpty()
                || plan.storyIds().stream().anyMatch(id -> id == null)
                || new HashSet<>(plan.storyIds()).size() != plan.storyIds().size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
    }

    private String lockProject(UUID projectId) {
        return db.sql("SELECT status FROM projects WHERE id = :id AND NOT archived FOR UPDATE")
            .param("id", projectId).query(String.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private List<Story> selected(UUID projectId, List<UUID> ids, int capacity) {
        var selected = db.sql("""
            SELECT * FROM backlog_items
            WHERE project_id=:project AND NOT archived AND NOT delivered AND id IN (:ids) ORDER BY priority
            """).param("project", projectId).param("ids", ids).query(Story.class).list();
        if (selected.size() != ids.size()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        long points = selected.stream().mapToLong(Story::points).sum();
        if (points > capacity) {
            throw new CapacityExceeded(points, capacity);
        }
        return selected;
    }

    private void saveSelection(UUID id, List<Story> selected) {
        for (Story story : selected) {
            db.sql("INSERT INTO sprint_stories VALUES (:sprint, :story, :points)")
                .param("sprint", id).param("story", story.id()).param("points", story.points()).update();
        }
    }

    private Details lockActiveSprint(UUID projectId, UUID id) {
        if (!lockProject(projectId).equals("ACTIF")) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return db.sql("""
            SELECT id, goal, start_date, end_date, capacity FROM sprints
            WHERE project_id=:project AND id=:id AND status='ACTIF' FOR UPDATE
            """).param("project", projectId).param("id", id).query(Details.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
    }

    record TaskRequest(UUID storyId, StoryController.Draft draft) {}

    @PostMapping("/sprints/{id}/tasks")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Sprint addTask(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody TaskRequest input,
                   @RequestHeader("Authorization") String token, @AuthenticationPrincipal Jwt user) {
        if (input.storyId() == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var current = lockActiveSprint(projectId, id);
        var previous = selection(id);
        if (previous.stream().anyMatch(s -> s.id().equals(input.storyId()))) {
            return new Sprint(current, previous);
        }
        if (input.draft() != null) {
            writer.create(projectId, input.storyId(), input.draft(), token, user);
        }
        var ids = new ArrayList<>(previous.stream().map(Story::id).toList());
        ids.add(input.storyId());
        var selected = selected(projectId, ids, current.capacity());
        var added = selected.stream().filter(s -> s.id().equals(input.storyId())).findFirst().orElseThrow();
        saveSelection(id, List.of(added));
        recordChange(projectId, id, "Ajout au Kanban · " + added.title(), user);
        boards.revise(id, previous, selected, token);
        return new Sprint(current, selected);
    }

    @PatchMapping("/sprints/{id}")
    @Transactional
    Sprint revise(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Plan plan,
                  @RequestHeader("Authorization") String token,
                  @org.springframework.security.core.annotation.AuthenticationPrincipal org.springframework.security.oauth2.jwt.Jwt user) {
        validate(plan);
        if (plan.reason() == null || plan.reason().isBlank() || plan.reason().length() > 500) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        var current = lockActiveSprint(projectId, id);
        if (!current.startDate().equals(plan.startDate())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var previous = selection(id);
        if (plan.previousIds() != null && !plan.previousIds().equals(previous.stream().map(Story::id).toList())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        var selected = selected(projectId, plan.storyIds(), plan.capacity());
        var details = new Details(id, plan.goal().strip(), current.startDate(), plan.endDate(), plan.capacity());
        db.sql("UPDATE sprints SET goal=:goal, end_date=:endDate, capacity=:capacity WHERE id=:id")
            .paramSource(details).update();
        db.sql("DELETE FROM sprint_stories WHERE sprint_id=:id").param("id", id).update();
        saveSelection(id, selected);
        recordChange(projectId, id, plan.reason().strip(), user);
        boards.revise(id, previous, selected, token);
        return new Sprint(details, selected);
    }

    private void recordChange(UUID projectId, UUID id, String reason, Jwt user) {
        db.sql("INSERT INTO sprint_changes (sprint_id,reason,author) VALUES (:id,:reason,:author)")
            .param("id", id).param("reason", reason).param("author", user.getClaimAsString("preferred_username")).update();
        TimelineController.record(db, projectId, "Sprint modifié · " + reason, user);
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
    record Plan(String goal, LocalDate startDate, LocalDate endDate, Integer capacity,
                List<UUID> storyIds, String reason, List<UUID> previousIds) {}
    record Story(UUID id, String title, int points, String description, String criteria, String epic,
                 UUID ownerId, String urgency, int priority, boolean archived, boolean delivered) {}
    record Details(UUID id, String goal, LocalDate startDate, LocalDate endDate, int capacity) {}
    record Sprint(Details details, List<Story> stories) {}
    record Change(String reason, String author, java.time.OffsetDateTime changedAt) {}
    record Backlog(List<Story> stories, Sprint activeSprint, List<Details> closedSprints, List<Story> items,
                   List<Change> changes, int backlogCapacity) {}
}
