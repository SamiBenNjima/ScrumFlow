package fr.scrumflow.planning;

import fr.scrumflow.planning.SprintController.Story;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/stories")
class StoryController {
    private final JdbcClient db;
    private final StoryWriter writer;

    StoryController(JdbcClient db, StoryWriter writer) {
        this.db = db;
        this.writer = writer;
    }

    record Draft(String title, Integer points, String description, String criteria, String epic,
                 UUID ownerId, String urgency) {}

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Story add(@PathVariable UUID projectId, @RequestBody Draft draft, @RequestHeader("Authorization") String token,
              @AuthenticationPrincipal Jwt user) {
        return writer.create(projectId, UUID.randomUUID(), draft, token, user);
    }

    record Change(Draft draft, Boolean archived, UUID swapWith) {}
    record Estimate(Integer points) {}

    @PatchMapping("/{id}/estimate")
    @Transactional
    Story estimate(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Estimate estimate,
                   @AuthenticationPrincipal Jwt user) {
        if (estimate.points() == null || estimate.points() < 1 || estimate.points() > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        writer.lock(projectId);
        Story item = find(projectId, id);
        if (item.archived() || item.delivered() || committed(id)) throw new ResponseStatusException(HttpStatus.CONFLICT);
        writer.checkCapacity(projectId, estimate.points() - item.points());
        db.sql("UPDATE stories SET points=:points WHERE project_id=:project AND id=:id")
            .param("points", estimate.points()).param("project", projectId).param("id", id).update();
        TimelineController.record(db, projectId, "Estimation · " + item.title() + " · " + item.points()
            + " → " + estimate.points() + " points", user);
        return find(projectId, id);
    }

    private boolean committed(UUID id) {
        return db.sql("""
            SELECT EXISTS (SELECT 1 FROM sprint_stories ss JOIN sprints s ON s.id=ss.sprint_id
            WHERE ss.story_id=:id AND s.status='ACTIF')
            """).param("id", id).query(Boolean.class).single();
    }

    @PatchMapping("/{id}")
    @Transactional
    Story update(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Change change,
                 @RequestHeader("Authorization") String token, @AuthenticationPrincipal Jwt user) {
        UUID team = writer.lock(projectId);
        Story item = find(projectId, id);
        boolean committed = committed(id);
        if (item.delivered() || (item.archived() && !Boolean.FALSE.equals(change.archived()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        if (change.draft() != null && change.archived() == null && change.swapWith() == null) {
            Draft draft = change.draft();
            writer.validate(draft, team, token);
            if (committed && (!item.title().equals(draft.title().strip()) || item.points() != draft.points())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            }
            writer.checkCapacity(projectId, draft.points() - item.points());
            TimelineController.record(db, projectId, "Story modifiée · " + draft.title().strip(), user);
            return writer.write(id, draft);
        }
        if (change.archived() != null && change.draft() == null && change.swapWith() == null) {
            if (committed) throw new ResponseStatusException(HttpStatus.CONFLICT);
            if (item.archived() && !change.archived()) writer.checkCapacity(projectId, item.points());
            db.sql("UPDATE stories SET archived=:archived WHERE id=:id").param("id", id)
                .param("archived", change.archived()).update();
            TimelineController.record(db, projectId, (change.archived() ? "Story archivée · " : "Story restaurée · ") + item.title(), user);
        } else if (change.swapWith() != null && change.archived() == null && change.draft() == null) {
            Story other = find(projectId, change.swapWith());
            if (other.archived() || other.delivered() || id.equals(other.id())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            rank(id, 0);
            rank(other.id(), item.priority());
            rank(id, other.priority());
        } else {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return find(projectId, id);
    }

    private void rank(UUID id, int priority) {
        db.sql("UPDATE stories SET priority=:priority WHERE id=:id").param("id", id).param("priority", priority).update();
    }

    private Story find(UUID projectId, UUID id) {
        return db.sql("SELECT * FROM backlog_items WHERE project_id=:project AND id=:id")
            .param("project", projectId).param("id", id).query(Story.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }
}
