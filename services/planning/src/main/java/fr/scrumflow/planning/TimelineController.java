package fr.scrumflow.planning;

import java.time.LocalDate;
import java.time.OffsetDateTime;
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
@RequestMapping("/api/v1")
class TimelineController {
    private final JdbcClient db;

    TimelineController(JdbcClient db) {
        this.db = db;
    }

    @GetMapping("/projects/{projectId}/timeline")
    Timeline timeline(@PathVariable UUID projectId) {
        var upcoming = db.sql("""
            SELECT id, title, due_date FROM milestones
            WHERE project_id=:project AND NOT completed ORDER BY due_date, id
            """).param("project", projectId).query(Milestone.class).list();
        var activity = db.sql("""
            SELECT id, label, author, occurred_at FROM project_activity
            WHERE project_id=:project ORDER BY occurred_at DESC, id DESC LIMIT 5
            """).param("project", projectId).query(Activity.class).list();
        return new Timeline(upcoming, activity);
    }

    @PostMapping("/projects/{projectId}/milestones")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Milestone add(@PathVariable UUID projectId, @RequestBody Draft input, @AuthenticationPrincipal Jwt user) {
        if (input.title() == null || input.title().isBlank() || input.title().length() > 150 || input.dueDate() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        requireActive(projectId);
        var milestone = new Milestone(UUID.randomUUID(), input.title().strip(), input.dueDate());
        db.sql("""
            INSERT INTO milestones (id,project_id,title,due_date) VALUES (:id,:project,:title,:due)
            """).param("id", milestone.id()).param("project", projectId).param("title", milestone.title())
            .param("due", milestone.dueDate()).update();
        record(db, projectId, "Jalon ajouté · " + milestone.title(), user);
        return milestone;
    }

    @PatchMapping("/projects/{projectId}/milestones/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void complete(@PathVariable UUID projectId, @PathVariable UUID id, @AuthenticationPrincipal Jwt user) {
        requireActive(projectId);
        db.sql("""
            UPDATE milestones SET completed=true WHERE project_id=:project AND id=:id AND NOT completed
            RETURNING title
            """).param("project", projectId).param("id", id).query(String.class).optional()
            .ifPresent(title -> record(db, projectId, "Jalon atteint · " + title, user));
    }

    record Release(UUID deliveryId, UUID milestoneId, String version) {}
    record Publication(UUID projectId, UUID milestoneId, String milestoneTitle, OffsetDateTime publishedAt, String author) {}

    @PostMapping("/internal/projects/{projectId}/publication")
    @Transactional
    Publication publish(@PathVariable UUID projectId, @RequestBody Release release, @AuthenticationPrincipal Jwt user) {
        requireActive(projectId);
        var previous = db.sql("SELECT * FROM publication_events WHERE delivery_id=:id")
            .param("id", release.deliveryId()).query(Publication.class).optional();
        if (previous.isPresent()) {
            if (!previous.get().projectId().equals(projectId)) throw new ResponseStatusException(HttpStatus.CONFLICT);
            return previous.get();
        }
        String title = null;
        if (release.milestoneId() != null) {
            title = db.sql("""
                UPDATE milestones SET completed=true WHERE id=:id AND project_id=:project AND NOT completed RETURNING title
                """).param("id", release.milestoneId()).param("project", projectId).query(String.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
        }
        record(db, projectId, "Version publiée · " + release.version() + (title == null ? "" : " · Jalon atteint · " + title), user);
        return db.sql("""
            INSERT INTO publication_events (delivery_id,project_id,milestone_id,milestone_title,author)
            VALUES (:delivery,:project,:milestone,:title,:author) RETURNING *
            """).param("delivery", release.deliveryId()).param("project", projectId)
            .param("milestone", release.milestoneId()).param("title", title)
            .param("author", user.getClaimAsString("preferred_username")).query(Publication.class).single();
    }

    private void requireActive(UUID id) {
        db.sql("SELECT id FROM projects WHERE id=:id AND NOT archived AND status='ACTIF' FOR UPDATE")
            .param("id", id).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    static void record(JdbcClient db, UUID projectId, String label, Jwt user) {
        db.sql("INSERT INTO project_activity (project_id,label,author) VALUES (:id,:label,:author)")
            .param("id", projectId).param("label", label).param("author", user.getClaimAsString("preferred_username")).update();
        db.sql("UPDATE projects SET updated_at=now() WHERE id=:id").param("id", projectId).update();
    }

    record Draft(String title, LocalDate dueDate) {}
    record Milestone(UUID id, String title, LocalDate dueDate) {}
    record Activity(long id, String label, String author, OffsetDateTime occurredAt) {}
    record Timeline(List<Milestone> milestones, List<Activity> activity) {}
}
