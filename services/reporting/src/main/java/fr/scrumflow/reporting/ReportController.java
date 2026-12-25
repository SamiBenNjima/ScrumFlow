package fr.scrumflow.reporting;

import fr.scrumflow.common.SprintClos;
import fr.scrumflow.common.SprintClos.Task;
import java.util.List;
import java.util.UUID;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.http.ResponseEntity;
import fr.scrumflow.common.ProjectAccess;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.json.JsonMapper;

@RestController
class ReportController {
    private final JdbcClient db;
    private final JsonMapper json;
    private final ProjectAccess planning;

    ReportController(JdbcClient db, JsonMapper json, ProjectAccess planning) {
        this.planning = planning;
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
    ResponseEntity<Report> report(@PathVariable UUID id, @RequestHeader("Authorization") String token) {
        String data = db.sql("SELECT payload FROM reports WHERE sprint_id = :id")
            .param("id", id).query(String.class).optional()
            .orElse(null);
        if (data == null) {
            planning.requireClosure(id, token);
            return ResponseEntity.accepted().header("Retry-After", "1").build();
        }
        return ResponseEntity.ok(json.readValue(data, Report.class));
    }

    record Report(String goal, int velocity, List<Task> done, List<Task> unfinished) {}
}
