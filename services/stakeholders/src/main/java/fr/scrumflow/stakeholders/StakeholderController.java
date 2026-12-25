package fr.scrumflow.stakeholders;

import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import fr.scrumflow.common.ProjectAccess;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/stakeholders")
class StakeholderController {
    private static final Set<String> LEVELS = Set.of("FAIBLE", "MOYEN", "ELEVE");
    private final JdbcClient db;
    private final ProjectAccess planning;

    StakeholderController(JdbcClient db, ProjectAccess planning) {
        this.db = db;
        this.planning = planning;
    }

    @GetMapping
    List<Stakeholder> list(@PathVariable UUID projectId) {
        return db.sql("""
            SELECT id, project_id, name, type, email, interest, influence
            FROM stakeholders WHERE project_id = :id ORDER BY name, id
            """).param("id", projectId).query(Stakeholder.class).list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Stakeholder add(@PathVariable UUID projectId, @RequestBody Input input,
                    @RequestHeader(HttpHeaders.AUTHORIZATION) String token) {
        if (input.name() == null || input.name().isBlank() || input.name().length() > 150
            || input.email() == null || input.email().length() > 254
            || !input.email().strip().matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")
            || !Set.of("CLIENT", "SPONSOR").contains(String.valueOf(input.type()))
            || !LEVELS.contains(String.valueOf(input.interest()))
            || !LEVELS.contains(String.valueOf(input.influence()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        planning.requireProject(projectId, token);
        var item = new Stakeholder(UUID.randomUUID(), projectId, input.name().strip(), input.type(),
            input.email().strip().toLowerCase(Locale.ROOT), input.interest(), input.influence());
        try {
            db.sql("""
                INSERT INTO stakeholders (id, project_id, name, type, email, interest, influence)
                VALUES (:id, :projectId, :name, :type, :email, :interest, :influence)
                """).paramSource(item).update();
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        return item;
    }

    @PatchMapping("/{id}")
    Stakeholder update(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Classification input) {
        if (!LEVELS.contains(String.valueOf(input.interest())) || !LEVELS.contains(String.valueOf(input.influence()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return db.sql("""
            UPDATE stakeholders SET interest=:interest, influence=:influence
            WHERE project_id=:project AND id=:id RETURNING *
            """).param("interest", input.interest()).param("influence", input.influence())
            .param("project", projectId).param("id", id).query(Stakeholder.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    record Classification(String interest, String influence) {}
    record Input(String name, String type, String email, String interest, String influence) {}
    record Stakeholder(UUID id, UUID projectId, String name, String type, String email,
                       String interest, String influence) {}
}
