package fr.scrumflow.planning;

import java.time.LocalDate;
import java.util.Base64;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects")
class ProjectController {
    private final JdbcClient database;
    private final RestClient teams = RestClient.create("http://teams:8080");

    ProjectController(JdbcClient database) {
        this.database = database;
    }

    private static final String PROJECTS = """
            WITH totals AS (
                SELECT project_id, SUM(points) AS total, SUM(points) FILTER (WHERE delivered) AS done
                FROM backlog_items WHERE NOT archived GROUP BY project_id
            )
            SELECT p.*, COALESCE(t.total, 0) AS total_points, COALESCE(t.done, 0) AS done_points,
                COALESCE(s.end_date, p.end_date) AS deadline
            FROM projects p LEFT JOIN totals t ON t.project_id = p.id
            LEFT JOIN sprints s ON s.project_id = p.id AND s.status = 'ACTIF'
            """;

    @GetMapping
    List<Project> projects(@org.springframework.security.core.annotation.AuthenticationPrincipal org.springframework.security.oauth2.jwt.Jwt user) {
        return database.sql(PROJECTS + """
            WHERE EXISTS (SELECT 1 FROM accounts a WHERE a.subject=:subject AND a.enabled
                AND (a.full_access OR EXISTS (SELECT 1 FROM project_access x
                    WHERE x.subject=a.subject AND x.project_id=p.id)))
            ORDER BY p.name, p.id
            """).param("subject", user.getSubject()).query(Project.class).list();
    }

    @GetMapping("/{id}")
    Project project(@PathVariable UUID id) {
        return database.sql(PROJECTS + " WHERE p.id = :id")
            .param("id", id).query(Project.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Project create(@RequestBody Draft draft, @RequestHeader("Authorization") String token,
                   @org.springframework.security.core.annotation.AuthenticationPrincipal org.springframework.security.oauth2.jwt.Jwt user) {
        validate(draft, token);
        UUID id = UUID.randomUUID();
        database.sql("""
            INSERT INTO projects (id, name, description, status, team_id, subtitle, start_date, end_date, cover)
            VALUES (:id, :name, :description, 'ACTIF', :teamId, :subtitle, :startDate, :endDate, :cover)
            """).param("id", id).params(fields(draft)).update();
        TimelineController.record(database, id, "Projet créé", user);
        return project(id);
    }

    @PatchMapping("/{id}")
    @Transactional
    Project edit(@PathVariable UUID id, @RequestBody Draft draft, @RequestHeader("Authorization") String token,
                 @org.springframework.security.core.annotation.AuthenticationPrincipal org.springframework.security.oauth2.jwt.Jwt user) {
        validate(draft, token);
        int count = database.sql("""
            UPDATE projects SET name=:name, description=:description, team_id=:teamId, subtitle=:subtitle,
                start_date=:startDate, end_date=:endDate, cover=:cover, updated_at=now()
            WHERE id=:id AND NOT archived AND status <> 'TERMINE'
            """).param("id", id).params(fields(draft)).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
        TimelineController.record(database, id, "Fiche du projet modifiée", user);
        return project(id);
    }

    @PatchMapping("/{id}/state")
    @Transactional
    Project changeState(@PathVariable UUID id, @RequestBody Change change) {
        database.sql("SELECT id FROM projects WHERE id=:id FOR UPDATE")
            .param("id", id).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        var current = project(id);
        boolean active = database.sql("SELECT EXISTS (SELECT 1 FROM sprints WHERE project_id=:id AND status='ACTIF')")
            .param("id", id).query(Boolean.class).single();
        if (active) throw new ResponseStatusException(HttpStatus.CONFLICT);
        String status = current.status();
        boolean archived = current.archived();
        switch (String.valueOf(change.action())) {
            case "ARCHIVER" -> archived = true;
            case "RESTAURER" -> archived = false;
            case "TERMINER" -> {
                if (archived) throw new ResponseStatusException(HttpStatus.CONFLICT);
                status = "TERMINE";
            }
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        database.sql("""
            UPDATE projects SET status=:status, archived=:archived, updated_at=now()
            WHERE id=:id
            """).param("id", id).param("status", status).param("archived", archived).update();
        return project(id);
    }

    private java.util.Map<String, Object> fields(Draft draft) {
        var values = new java.util.HashMap<String, Object>();
        values.put("name", draft.name().strip());
        values.put("subtitle", draft.subtitle() == null ? "" : draft.subtitle().strip());
        values.put("description", draft.description().strip());
        values.put("teamId", draft.teamId());
        values.put("startDate", draft.startDate());
        values.put("endDate", draft.endDate());
        values.put("cover", draft.cover());
        return values;
    }

    private void validate(Draft draft, String token) {
        if (draft.name() == null || draft.name().isBlank() || draft.name().length() > 120
                || draft.description() == null || draft.description().length() > 2000 || draft.teamId() == null
                || (draft.subtitle() != null && draft.subtitle().length() > 150)
                || (draft.startDate() != null && draft.endDate() != null && draft.endDate().isBefore(draft.startDate()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (draft.cover() != null) {
            String prefix = "data:image/jpeg;base64,";
            if (!draft.cover().startsWith(prefix) || draft.cover().length() > 450000) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            try {
                byte[] bytes = Base64.getDecoder().decode(draft.cover().substring(prefix.length()));
                if (bytes.length < 3 || bytes[0] != -1 || bytes[1] != -40 || bytes[2] != -1) {
                    throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
                }
            } catch (IllegalArgumentException e) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        }
        try {
            teams.get().uri("/api/v1/teams/{id}", draft.teamId())
                .header("Authorization", token).retrieve().toBodilessEntity();
        } catch (HttpClientErrorException.NotFound e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    record Change(String action) {}
    record Draft(String name, String description, UUID teamId, String subtitle, LocalDate startDate,
                 LocalDate endDate, String cover) {}
    record Project(UUID id, String name, String description, String status, UUID teamId, String subtitle,
                   LocalDate startDate, LocalDate endDate, String cover, boolean archived,
                   java.time.OffsetDateTime updatedAt, Long totalPoints, Long donePoints, LocalDate deadline) {}
}
