package fr.scrumflow.risks;

import fr.scrumflow.common.ProjectAccess;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/risks")
class RiskController {
    private final JdbcClient db;
    private final ProjectAccess projects;

    RiskController(JdbcClient db, ProjectAccess projects) {
        this.db = db;
        this.projects = projects;
    }

    @GetMapping
    List<Risk> list(@PathVariable UUID projectId, @RequestHeader("Authorization") String token) {
        projects.requireProject(projectId, token);
        return db.sql("""
            SELECT id, description, probability, impact, score, mitigation, closed FROM risks
            WHERE project_id = :project ORDER BY score DESC, description
            """).param("project", projectId).query(Risk.class).list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Risk add(@PathVariable UUID projectId, @RequestBody Input input, @RequestHeader("Authorization") String token) {
        if (input.description() == null || input.description().isBlank() || input.description().length() > 500
                || !valid(input.probability()) || !valid(input.impact())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        projects.requireProject(projectId, token);
        return db.sql("""
            INSERT INTO risks (id, project_id, description, probability, impact)
            VALUES (:id, :project, :description, :probability, :impact)
            RETURNING id, description, probability, impact, score, mitigation, closed
            """).param("id", UUID.randomUUID()).param("project", projectId)
            .param("description", input.description().strip()).param("probability", input.probability())
            .param("impact", input.impact()).query(Risk.class).single();
    }

    private boolean valid(Integer value) {
        return value != null && value >= 1 && value <= 5;
    }

    record Input(String description, Integer probability, Integer impact) {}
    @PatchMapping("/{id}")
    Risk update(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Action input) {
        if (input.mitigation() == null || input.mitigation().isBlank() || input.mitigation().length() > 1000) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return db.sql("""
            UPDATE risks SET mitigation=:plan, closed=:closed WHERE id=:id AND project_id=:project
            RETURNING id, description, probability, impact, score, mitigation, closed
            """).param("plan", input.mitigation().strip()).param("closed", input.closed())
            .param("id", id).param("project", projectId).query(Risk.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    record Action(String mitigation, boolean closed) {}
    record Risk(UUID id, String description, int probability, int impact, int score, String mitigation, boolean closed) {}
}
