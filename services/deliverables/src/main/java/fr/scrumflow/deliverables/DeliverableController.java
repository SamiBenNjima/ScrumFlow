package fr.scrumflow.deliverables;

import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1")
class DeliverableController {
    private final JdbcClient db;
    private final RestClient planning;

    DeliverableController(JdbcClient db, @Value("${PLANNING_URL:http://planning:8080}") String url) {
        this.db = db;
        this.planning = RestClient.create(url);
    }

    @GetMapping("/projects/{projectId}/deliverables")
    List<Deliverable> list(@PathVariable UUID projectId) {
        return db.sql("""
            SELECT id, sprint_id, version, description, status, submitted_by, approved_by, rejection_reason
            FROM deliverables WHERE project_id = :project ORDER BY submitted_at DESC, id
            """).param("project", projectId).query(Deliverable.class).list();
    }

    @PostMapping("/projects/{projectId}/deliverables")
    @ResponseStatus(HttpStatus.CREATED)
    Deliverable submit(@PathVariable UUID projectId, @RequestBody Submission input,
                       @AuthenticationPrincipal Jwt user) {
        if (input.sprintId() == null || input.version() == null || input.version().isBlank()
                || input.version().length() > 40 || input.description() == null
                || input.description().isBlank() || input.description().length() > 1000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        requireClosedSprint(projectId, input.sprintId(), user);
        try {
            return db.sql("""
                INSERT INTO deliverables (id, project_id, sprint_id, version, description, status, submitted_by)
                VALUES (:id, :project, :sprint, :version, :description, 'EN_ATTENTE', :user)
                RETURNING id, sprint_id, version, description, status, submitted_by, approved_by, rejection_reason
                """).param("id", UUID.randomUUID()).param("project", projectId)
                .param("sprint", input.sprintId()).param("version", input.version().strip())
                .param("description", input.description().strip()).param("user", user.getClaimAsString("preferred_username"))
                .query(Deliverable.class).single();
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

    private void requireClosedSprint(UUID projectId, UUID sprintId, Jwt user) {
        try {
            var backlog = planning.get().uri("/api/v1/projects/{id}/stories", projectId)
                .headers(headers -> headers.setBearerAuth(user.getTokenValue())).retrieve().body(Backlog.class);
            if (backlog == null || backlog.closedSprints().stream().noneMatch(s -> s.id().equals(sprintId))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        } catch (HttpClientErrorException.NotFound e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    @PostMapping("/deliverables/{id}/approve")
    Deliverable approve(@PathVariable UUID id, @AuthenticationPrincipal Jwt user) {
        return db.sql("""
            UPDATE deliverables SET status = 'VALIDE', approved_by = :user, approved_at = now()
            WHERE id = :id AND status = 'EN_ATTENTE'
            RETURNING id, sprint_id, version, description, status, submitted_by, approved_by, rejection_reason
            """).param("id", id).param("user", user.getClaimAsString("preferred_username"))
            .query(Deliverable.class).optional().orElseGet(() -> existing(id));
    }

    private Deliverable existing(UUID id) {
        return db.sql("""
            SELECT id, sprint_id, version, description, status, submitted_by, approved_by, rejection_reason
            FROM deliverables WHERE id = :id
            """).param("id", id).query(Deliverable.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    record Submission(UUID sprintId, String version, String description) {}
    record Deliverable(UUID id, UUID sprintId, String version, String description, String status,
                       String submittedBy, String approvedBy, String rejectionReason) {}
    record Backlog(List<Sprint> closedSprints) {}
    record Sprint(UUID id) {}

    @PostMapping("/deliverables/{id}/reject")
    Deliverable reject(@PathVariable UUID id, @AuthenticationPrincipal Jwt user, @RequestBody Rejection input) {
        if (input.reason() == null || input.reason().isBlank() || input.reason().length() > 1000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return db.sql("""
            UPDATE deliverables SET status='REJETE', rejection_reason=:reason, approved_by=:user, approved_at=now()
            WHERE id=:id AND status='EN_ATTENTE'
            RETURNING id, sprint_id, version, description, status, submitted_by, approved_by, rejection_reason
            """).param("id", id).param("reason", input.reason().strip())
            .param("user", user.getClaimAsString("preferred_username")).query(Deliverable.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
    }

    record Rejection(String reason) {}
}
