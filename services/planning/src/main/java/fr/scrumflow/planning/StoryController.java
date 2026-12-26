package fr.scrumflow.planning;

import fr.scrumflow.planning.SprintController.Story;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/stories")
class StoryController {
    private final JdbcClient db;
    private final RestClient teams = RestClient.create("http://teams:8080");

    StoryController(JdbcClient db) {
        this.db = db;
    }

    record Draft(String title, Integer points, String description, String criteria, String epic,
                 UUID ownerId, String urgency) {}
    record Member(UUID userId) {}
    record Team(List<Member> members) {}

    private UUID lock(UUID projectId) {
        return db.sql("SELECT team_id FROM projects WHERE id=:id AND status='ACTIF' AND NOT archived FOR UPDATE")
            .param("id", projectId).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private void validate(Draft draft, UUID team, String token) {
        if (draft.title() == null || draft.title().isBlank() || draft.title().length() > 200
                || draft.points() == null || draft.points() < 1 || draft.points() > 100
                || (draft.description() != null && draft.description().length() > 4000)
                || (draft.criteria() != null && draft.criteria().length() > 4000)
                || (draft.epic() != null && draft.epic().length() > 150)
                || (draft.urgency() != null && !List.of("HAUTE", "NORMALE", "BASSE").contains(draft.urgency()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (draft.ownerId() == null) return;
        try {
            var roster = teams.get().uri("/api/v1/teams/{id}", team).header("Authorization", token)
                .retrieve().body(Team.class);
            if (roster.members().stream().noneMatch(m -> m.userId().equals(draft.ownerId()))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Story add(@PathVariable UUID projectId, @RequestBody Draft draft, @RequestHeader("Authorization") String token,
              @AuthenticationPrincipal Jwt user) {
        validate(draft, lock(projectId), token);
        UUID id = UUID.randomUUID();
        db.sql("""
            INSERT INTO stories (id, project_id, title, points, priority)
            SELECT :id, :project, :title, :points, COALESCE(MAX(priority),0)+1 FROM stories WHERE project_id=:project
            """).param("id", id).param("project", projectId).param("title", draft.title().strip())
            .param("points", draft.points()).update();
        TimelineController.record(db, projectId, "Story ajoutée · " + draft.title().strip(), user);
        return write(id, draft);
    }

    private Story write(UUID id, Draft draft) {
        return db.sql("""
            UPDATE stories SET title=:title, points=:points, description=coalesce(:description,''),
                criteria=coalesce(:criteria,''), epic=coalesce(:epic,''), owner_id=:ownerId,
                urgency=coalesce(:urgency,'NORMALE') WHERE id=:id RETURNING *, false AS delivered
            """).param("id", id).param("title", draft.title().strip()).param("points", draft.points())
            .param("description", draft.description()).param("criteria", draft.criteria()).param("epic", draft.epic())
            .param("ownerId", draft.ownerId()).param("urgency", draft.urgency()).query(Story.class).single();
    }

    record Change(Draft draft, Boolean archived, UUID swapWith) {}

    @PatchMapping("/{id}")
    @Transactional
    Story update(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Change change,
                 @RequestHeader("Authorization") String token, @AuthenticationPrincipal Jwt user) {
        UUID team = lock(projectId);
        Story item = find(projectId, id);
        boolean committed = db.sql("""
            SELECT EXISTS (SELECT 1 FROM sprint_stories ss JOIN sprints s ON s.id=ss.sprint_id
            WHERE ss.story_id=:id AND s.status='ACTIF')
            """).param("id", id).query(Boolean.class).single();
        if (item.delivered() || (item.archived() && !Boolean.FALSE.equals(change.archived()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        if (change.draft() != null && change.archived() == null && change.swapWith() == null) {
            Draft draft = change.draft();
            validate(draft, team, token);
            if (committed && (!item.title().equals(draft.title().strip()) || item.points() != draft.points())) {
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            }
            TimelineController.record(db, projectId, "Story modifiée · " + draft.title().strip(), user);
            return write(id, draft);
        }
        if (change.archived() != null && change.draft() == null && change.swapWith() == null) {
            if (committed) throw new ResponseStatusException(HttpStatus.CONFLICT);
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
