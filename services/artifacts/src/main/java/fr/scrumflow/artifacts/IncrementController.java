package fr.scrumflow.artifacts;

import fr.scrumflow.common.SprintClos;
import fr.scrumflow.common.SprintClos.Task;
import java.util.List;
import java.util.UUID;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@RestController
class IncrementController {
    private final JdbcClient db;
    private final JsonMapper json;

    IncrementController(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    @RabbitListener(queues = "sprint.increments")
    void consume(String payload) {
        var event = json.readValue(payload, SprintClos.class);
        var done = event.tasks().stream().filter(Task::completed).toList();
        db.sql("INSERT INTO increments VALUES (:id, :payload) ON CONFLICT DO NOTHING")
            .param("id", event.sprintId()).param("payload", json.writeValueAsString(done)).update();
    }

    @GetMapping("/api/v1/sprints/{id}/increment")
    List<Task> increment(@PathVariable UUID id) {
        String data = db.sql("SELECT payload FROM increments WHERE sprint_id = :id")
            .param("id", id).query(String.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return List.of(json.readValue(data, Task[].class));
    }
}
