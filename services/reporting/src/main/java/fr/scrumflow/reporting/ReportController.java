package fr.scrumflow.reporting;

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
class ReportController {
    private final JdbcClient db;
    private final JsonMapper json;

    ReportController(JdbcClient db, JsonMapper json) {
        this.db = db;
        this.json = json;
    }

    @RabbitListener(queues = "sprint.reports")
    void consume(String payload) {
        var event = json.readValue(payload, SprintClos.class);
        var done = event.tasks().stream().filter(Task::completed).toList();
        var unfinished = event.tasks().stream().filter(task -> !task.completed()).toList();
        int velocity = done.stream().mapToInt(Task::points).sum();
        var report = new Report(event.goal(), velocity, done, unfinished);
        db.sql("INSERT INTO reports VALUES (:id, :payload) ON CONFLICT DO NOTHING")
            .param("id", event.sprintId()).param("payload", json.writeValueAsString(report)).update();
    }

    @GetMapping("/api/v1/sprints/{id}/report")
    Report report(@PathVariable UUID id) {
        String data = db.sql("SELECT payload FROM reports WHERE sprint_id = :id")
            .param("id", id).query(String.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return json.readValue(data, Report.class);
    }

    record Report(String goal, int velocity, List<Task> done, List<Task> unfinished) {}
}
