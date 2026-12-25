package fr.scrumflow.planning;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;

@RestController
class ProjectController {
    private final JdbcClient database;

    ProjectController(JdbcClient database) {
        this.database = database;
    }

    @GetMapping("/api/v1/projects")
    List<Project> projects() {
        return database.sql("""
            SELECT id, name, description, status, team_id
            FROM projects ORDER BY name, id
            """)
            .query((row, index) -> new Project(
                row.getObject("id", UUID.class),
                row.getString("name"),
                row.getString("description"),
                row.getString("status"),
                row.getObject("team_id", UUID.class)))
            .list();
    }

    @PostMapping("/api/v1/projects")
    @ResponseStatus(HttpStatus.CREATED)
    Project create(@RequestBody Draft draft, @RequestHeader("Authorization") String token) {
        if (draft.name() == null || draft.name().isBlank() || draft.name().length() > 120
                || draft.description() == null || draft.description().length() > 2000 || draft.teamId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        try {
            RestClient.create("http://teams:8080").get().uri("/api/v1/teams/{id}", draft.teamId())
                .header("Authorization", token).retrieve().toBodilessEntity();
        } catch (HttpClientErrorException.NotFound e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        return database.sql("""
            INSERT INTO projects (id, name, description, status, team_id)
            VALUES (:id, :name, :description, 'ACTIF', :team) RETURNING *
            """).param("id", UUID.randomUUID()).param("name", draft.name().strip())
            .param("description", draft.description().strip()).param("team", draft.teamId()).query(Project.class).single();
    }

    record Draft(String name, String description, UUID teamId) {}

    @GetMapping("/api/v1/projects/{id}")
    Project project(@PathVariable UUID id) {
        return database.sql("SELECT id, name, description, status, team_id FROM projects WHERE id = :id")
            .param("id", id).query(Project.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    record Project(UUID id, String name, String description, String status, UUID teamId) {}
}
