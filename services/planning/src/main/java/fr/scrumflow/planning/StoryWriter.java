package fr.scrumflow.planning;

import fr.scrumflow.planning.SprintController.Story;
import fr.scrumflow.planning.StoryController.Draft;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@Component
class StoryWriter {
    private final JdbcClient db;
    private final RestClient teams = RestClient.create("http://teams:8080");

    StoryWriter(JdbcClient db) {
        this.db = db;
    }

    record Member(UUID userId) {}
    record Team(List<Member> members) {}

    UUID lock(UUID projectId) {
        return db.sql("SELECT team_id FROM projects WHERE id=:id AND status='ACTIF' AND NOT archived FOR UPDATE")
            .param("id", projectId).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    void validate(Draft draft, UUID team, String token) {
        if (draft == null || draft.title() == null || draft.title().isBlank() || draft.title().length() > 200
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

    Story create(UUID projectId, UUID id, Draft draft, String token, Jwt user) {
        validate(draft, lock(projectId), token);
        checkCapacity(projectId, draft.points());
        int inserted = db.sql("""
            INSERT INTO stories (id, project_id, title, points, priority)
            SELECT :id, :project, :title, :points, COALESCE(MAX(priority),0)+1 FROM stories WHERE project_id=:project
            ON CONFLICT (id) DO NOTHING
            """).param("id", id).param("project", projectId).param("title", draft.title().strip())
            .param("points", draft.points()).update();
        if (inserted == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
        TimelineController.record(db, projectId, "Story ajoutée · " + draft.title().strip(), user);
        return write(id, draft);
    }

    // Callers hold the project lock, serializing all changes to the open backlog.
    void checkCapacity(UUID projectId, int additionalPoints) {
        if (additionalPoints <= 0) return;
        int capacity = db.sql("SELECT backlog_capacity FROM projects WHERE id=:project")
            .param("project", projectId).query(Integer.class).single();
        checkLimit(projectId, capacity, additionalPoints);
    }

    void checkLimit(UUID projectId, int capacity, int additionalPoints) {
        long points = db.sql("""
            SELECT COALESCE(SUM(points), 0) FROM backlog_items
            WHERE project_id=:project AND NOT archived AND NOT delivered
            """).param("project", projectId).query(Long.class).single() + additionalPoints;
        if (points > capacity) throw new BacklogCapacityExceeded(points, capacity);
    }

    Story write(UUID id, Draft draft) {
        return db.sql("""
            UPDATE stories SET title=:title, points=:points, description=coalesce(:description,''),
                criteria=coalesce(:criteria,''), epic=coalesce(:epic,''), owner_id=:ownerId,
                urgency=coalesce(:urgency,'NORMALE') WHERE id=:id RETURNING *, false AS delivered
            """).param("id", id).param("title", draft.title().strip()).param("points", draft.points())
            .param("description", draft.description()).param("criteria", draft.criteria()).param("epic", draft.epic())
            .param("ownerId", draft.ownerId()).param("urgency", draft.urgency()).query(Story.class).single();
    }
}
