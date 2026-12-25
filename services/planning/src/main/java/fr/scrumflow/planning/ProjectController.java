package fr.scrumflow.planning;

import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.RestController;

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

    @GetMapping("/api/v1/projects/{id}")
    Project project(@PathVariable UUID id) {
        return database.sql("SELECT id, name, description, status, team_id FROM projects WHERE id = :id")
            .param("id", id).query(Project.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    record Project(UUID id, String name, String description, String status, UUID teamId) {}
}
