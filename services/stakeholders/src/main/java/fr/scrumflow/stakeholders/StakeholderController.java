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
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/stakeholders")
class StakeholderController {
    private static final Set<String> LEVELS = Set.of("FAIBLE", "MOYEN", "ELEVE");
    private final JdbcClient db;
    private final RestClient planning = RestClient.create("http://planning:8080");

    StakeholderController(JdbcClient db) {
        this.db = db;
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
        try {
            planning.get().uri("/api/v1/projects/{id}", projectId)
                .header(HttpHeaders.AUTHORIZATION, token).retrieve().toBodilessEntity();
        } catch (HttpClientErrorException.NotFound e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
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

    record Input(String name, String type, String email, String interest, String influence) {}
    record Stakeholder(UUID id, UUID projectId, String name, String type, String email,
                       String interest, String influence) {}
}
