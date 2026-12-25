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
    List<Summary> teams() {
        return db.sql("SELECT id, name FROM teams ORDER BY name, id").query(Summary.class).list();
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
    record Summary(UUID id, String name) {}
}
