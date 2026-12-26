package fr.scrumflow.deliverables;

import java.net.URI;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.List;
import org.springframework.transaction.annotation.Transactional;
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

    @GetMapping("/internal/deliverables/{id}/scope")
    UUID scope(@PathVariable UUID id) {
        return db.sql("SELECT project_id FROM deliverables WHERE id=:id").param("id", id).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @GetMapping("/projects/{projectId}/deliverables")
    List<Deliverable> list(@PathVariable UUID projectId) {
        return db.sql("""
            SELECT *
            FROM deliverables WHERE project_id = :project ORDER BY submitted_at DESC, id
            """).param("project", projectId).query(Deliverable.class).list();
    }

    @PostMapping("/projects/{projectId}/deliverables")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Deliverable submit(@PathVariable UUID projectId, @RequestBody Submission input,
                       @AuthenticationPrincipal Jwt user) {
        if (input.sprintId() == null || input.version() == null || input.version().isBlank()
                || input.version().length() > 40 || input.description() == null
                || input.description().isBlank() || input.description().length() > 1000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        requireClosedSprint(projectId, input.sprintId(), user);
        if (input.previousId() != null) {
            var previous = db.sql("SELECT * FROM deliverables WHERE id=:id AND project_id=:project AND status='REJETE'")
                .param("id", input.previousId()).param("project", projectId).query(Deliverable.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST));
            if (!previous.sprintId().equals(input.sprintId())) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        String link = validateLink(input.link());
        if (link != null && input.file() != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        byte[] bytes = input.file() == null ? null : decode(input.file());
        try {
            var delivery = db.sql("""
                INSERT INTO deliverables (id, project_id, sprint_id, version, description, status, submitted_by,
                    previous_id, link, filename, content_type, byte_size)
                VALUES (:id, :project, :sprint, :version, :description, 'EN_ATTENTE', :user,
                    :previous, :link, :filename, :type, :size)
                RETURNING *
                """).param("id", UUID.randomUUID()).param("project", projectId)
                .param("sprint", input.sprintId()).param("version", input.version().strip())
                .param("description", input.description().strip()).param("user", user.getClaimAsString("preferred_username"))
                .param("previous", input.previousId()).param("link", link)
                .param("filename", bytes == null ? null : input.file().filename())
                .param("type", bytes == null ? null : input.file().contentType())
                .param("size", bytes == null ? null : bytes.length)
                .query(Deliverable.class).single();
            if (bytes != null) {
                db.sql("INSERT INTO delivery_files (delivery_id,contents) VALUES (:id,:bytes)")
                    .param("id", delivery.id()).param("bytes", bytes).update();
            }
            return delivery;
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

    private String validateLink(String link) {
        if (link == null || link.isBlank()) return null;
        try {
            URI uri = URI.create(link.strip());
            if (link.length() <= 2048 && uri.getHost() != null && uri.getUserInfo() == null
                    && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))) {
                return uri.toASCIIString();
            }
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
    }

    private byte[] decode(FileData file) {
        if (file.filename() == null || file.filename().isBlank() || file.filename().length() > 200
                || file.filename().matches(".*[\\\\/\\p{Cntrl}].*") || file.contents() == null
                || file.contents().length() > 7000000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        byte[] bytes;
        try {
            bytes = Base64.getDecoder().decode(file.contents());
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        boolean valid = switch (String.valueOf(file.contentType())) {
            case "application/pdf" -> file.contents().startsWith("JVBERi0");
            case "image/jpeg" -> file.contents().startsWith("/9j/");
            case "image/png" -> file.contents().startsWith("iVBORw0KGgo");
            case "text/plain" -> true;
            default -> false;
        };
        if (!valid || bytes.length == 0 || bytes.length > 5 * 1024 * 1024) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        return bytes;
    }

    @GetMapping("/deliverables/{id}/file")
    FileData file(@PathVariable UUID id) {
        return db.sql("""
            SELECT d.filename,d.content_type,encode(f.contents,'base64') AS contents
            FROM delivery_files f JOIN deliverables d ON d.id=f.delivery_id WHERE d.id=:id
            """).param("id", id).query(FileData.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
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
            RETURNING *
            """).param("id", id).param("user", user.getClaimAsString("preferred_username"))
            .query(Deliverable.class).optional().orElseGet(() -> existing(id));
    }

    private Deliverable existing(UUID id) {
        return db.sql("""
            SELECT *
            FROM deliverables WHERE id = :id
            """).param("id", id).query(Deliverable.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    record FileData(String filename, String contentType, String contents) {}
    record Submission(UUID sprintId, String version, String description, UUID previousId, String link, FileData file) {}
    record Deliverable(UUID id, UUID projectId, UUID sprintId, String version, String description, String status,
                       String submittedBy, String approvedBy, String rejectionReason, OffsetDateTime submittedAt,
                       OffsetDateTime approvedAt, UUID previousId, String link, String filename, String contentType,
                       Integer byteSize, String publishedBy, OffsetDateTime publishedAt, UUID milestoneId, String milestoneTitle) {}
    record Publish(UUID milestoneId) {}
    record Release(UUID deliveryId, UUID milestoneId, String version) {}
    record Publication(UUID milestoneId, String milestoneTitle, OffsetDateTime publishedAt, String author) {}

    @PostMapping("/deliverables/{id}/publish")
    @Transactional
    Deliverable publish(@PathVariable UUID id, @AuthenticationPrincipal Jwt user, @RequestBody Publish input) {
        var delivery = db.sql("SELECT * FROM deliverables WHERE id=:id FOR UPDATE")
            .param("id", id).query(Deliverable.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!delivery.status().equals("VALIDE")) throw new ResponseStatusException(HttpStatus.CONFLICT);
        if (delivery.publishedAt() != null) return delivery;
        Publication publication;
        try {
            publication = planning.post().uri("/api/v1/internal/projects/{id}/publication", delivery.projectId())
                .headers(h -> h.setBearerAuth(user.getTokenValue()))
                .body(new Release(id, input.milestoneId(), delivery.version())).retrieve().body(Publication.class);
        } catch (HttpClientErrorException.Conflict e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        return db.sql("""
            UPDATE deliverables SET published_at=:publishedAt, published_by=:author,
                milestone_id=:milestoneId, milestone_title=:milestoneTitle WHERE id=:id RETURNING *
            """).param("id", id).param("publishedAt", publication.publishedAt()).param("author", publication.author())
            .param("milestoneId", publication.milestoneId()).param("milestoneTitle", publication.milestoneTitle())
            .query(Deliverable.class).single();
    }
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
            RETURNING *
            """).param("id", id).param("reason", input.reason().strip())
            .param("user", user.getClaimAsString("preferred_username")).query(Deliverable.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT));
    }

    record Rejection(String reason) {}
}
