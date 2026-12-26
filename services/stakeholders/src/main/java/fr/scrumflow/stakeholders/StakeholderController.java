package fr.scrumflow.stakeholders;

import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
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
            SELECT *
            FROM stakeholders WHERE project_id = :id ORDER BY name, id
            """).param("id", projectId).query(Stakeholder.class).list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Stakeholder add(@PathVariable UUID projectId, @RequestBody Input input,
                    @RequestHeader(HttpHeaders.AUTHORIZATION) String token) {
        validate(input);
        planning.requireProject(projectId, token);
        var item = new Stakeholder(UUID.randomUUID(), projectId, input.name().strip(), input.type(),
            input.email().strip().toLowerCase(Locale.ROOT), input.interest(), input.influence(),
            input.phone(), input.nextContact(), false);
        try {
            db.sql("""
                INSERT INTO stakeholders (id, project_id, name, type, email, interest, influence, phone, next_contact)
                VALUES (:id, :projectId, :name, :type, :email, :interest, :influence, :phone, :nextContact)
                """).paramSource(item).update();
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        return item;
    }

    private void validate(Input input) {
        if (input.phone() != null && !input.phone().isBlank() && !input.phone().matches("[+0-9(). -]{5,30}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (input.name() == null || input.name().isBlank() || input.name().length() > 150
            || input.email() == null || input.email().length() > 254
            || !input.email().strip().matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")
            || !Set.of("CLIENT", "SPONSOR").contains(String.valueOf(input.type()))
            || !LEVELS.contains(String.valueOf(input.interest()))
            || !LEVELS.contains(String.valueOf(input.influence()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
    }

    @PatchMapping("/{id}")
    Stakeholder update(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Input input) {
        boolean classification = input.name() == null && input.email() == null && input.type() == null;
        if (classification) {
            if (!LEVELS.contains(String.valueOf(input.interest())) || !LEVELS.contains(String.valueOf(input.influence()))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
            return db.sql("""
                UPDATE stakeholders SET interest=:interest, influence=:influence
                WHERE project_id=:project AND id=:id AND NOT archived RETURNING *
                """).paramSource(input).param("project", projectId).param("id", id)
                .query(Stakeholder.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        }
        validate(input);
        try {
            return db.sql("""
                UPDATE stakeholders SET name=:name, type=:type, email=:email, interest=:interest,
                    influence=:influence, phone=:phone, next_contact=:nextContact
                WHERE project_id=:project AND id=:id AND NOT archived RETURNING *
                """).param("name", input.name().strip()).param("type", input.type())
                .param("email", input.email().strip().toLowerCase(Locale.ROOT))
                .param("interest", input.interest()).param("influence", input.influence())
                .param("phone", input.phone()).param("nextContact", input.nextContact())
                .param("project", projectId).param("id", id).query(Stakeholder.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

    @DeleteMapping("/{id}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable UUID projectId, @PathVariable UUID id,
                @RequestHeader(HttpHeaders.AUTHORIZATION) String token) {
        planning.requireEditableProject(projectId, token);
        db.sql("SELECT id FROM stakeholders WHERE project_id=:project AND id=:id FOR UPDATE")
            .param("project", projectId).param("id", id).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        db.sql("DELETE FROM exchanges WHERE stakeholder_id=:id").param("id", id).update();
        db.sql("DELETE FROM expectations WHERE stakeholder_id=:id").param("id", id).update();
        db.sql("DELETE FROM stakeholders WHERE project_id=:project AND id=:id")
            .param("project", projectId).param("id", id).update();
    }

    @PatchMapping("/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archive(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Archive input) {
        if (db.sql("UPDATE stakeholders SET archived=:archived WHERE id=:id AND project_id=:project")
                .param("archived", input.archived()).param("id", id).param("project", projectId).update() == 0) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    record Archive(boolean archived) {}
    record Input(String name, String type, String email, String interest, String influence,
                 String phone, LocalDate nextContact) {}
    record Stakeholder(UUID id, UUID projectId, String name, String type, String email,
                       String interest, String influence, String phone, LocalDate nextContact, boolean archived) {}
}
