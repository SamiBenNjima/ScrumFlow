package fr.scrumflow.teams;

import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/teams")
class TeamsController {
    private final JdbcClient db;

    TeamsController(JdbcClient db) {
        this.db = db;
    }

    @GetMapping
    List<Summary> teams(@RequestHeader(value="X-Teams", defaultValue="*") String scope) {
        return db.sql("""
            SELECT t.id, t.name, COALESCE(string_agg(m.name, ' · ' ORDER BY m.name), '') AS members
            FROM teams t LEFT JOIN members m ON m.team_id = t.id
            WHERE :scope='*' OR t.id::text=ANY(string_to_array(:scope, ','))
            GROUP BY t.id ORDER BY t.name, t.id
            """).param("scope", scope).query(Summary.class).list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Summary create(@RequestBody Draft input) {
        if (input.name() == null || input.name().isBlank() || input.name().length() > 100) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return db.sql("INSERT INTO teams VALUES (:id, :name) RETURNING id, name")
            .param("id", UUID.randomUUID()).param("name", input.name().strip()).query(Summary.class).single();
    }

    record Draft(String name) {}
    record Summary(UUID id, String name, String members) {}
}
