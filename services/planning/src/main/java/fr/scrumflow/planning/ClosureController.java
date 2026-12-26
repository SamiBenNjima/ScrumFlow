package fr.scrumflow.planning;

import fr.scrumflow.common.SprintClos;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

@RestController
@RequestMapping("/api/v1/sprints/{id}")
class ClosureController {
    private final JdbcClient db;
    private final BoardClient boards;
    private final SprintController planning;
    private final JsonMapper json;

    ClosureController(JdbcClient db, BoardClient boards, SprintController planning, JsonMapper json) {
        this.db = db;
        this.boards = boards;
        this.planning = planning;
        this.json = json;
    }

    @GetMapping("/selection")
    List<SprintController.Story> selection(@PathVariable UUID id) {
        var stories = planning.selection(id);
        if (stories.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        return stories;
    }

    @GetMapping("/closure")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void requireClosure(@PathVariable UUID id) {
        if (db.sql("SELECT sprint_id FROM sprint_closures WHERE sprint_id = :id")
                .param("id", id).query(UUID.class).optional().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    @PostMapping("/close")
    @Transactional
    SprintClos close(@PathVariable UUID id, @RequestHeader("Authorization") String token,
                     @RequestParam(required=false) Long revision,
                     @org.springframework.security.core.annotation.AuthenticationPrincipal org.springframework.security.oauth2.jwt.Jwt user) {
        var sprint = db.sql("SELECT project_id, goal, status FROM sprints WHERE id = :id FOR UPDATE")
            .param("id", id).query(Sprint.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if ("TERMINE".equals(sprint.status())) {
            String payload = db.sql("SELECT payload FROM sprint_closures WHERE sprint_id = :id")
                .param("id", id).query(String.class).single();
            return json.readValue(payload, SprintClos.class);
        }
        var tasks = boards.freeze(id, token, revision);
        var stories = planning.selection(id);
        if (stories.size() != tasks.size() || stories.stream().anyMatch(story -> tasks.stream()
                .noneMatch(t -> t.storyId().equals(story.id()) && t.points() == story.points()))) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        var event = new SprintClos(id, sprint.projectId(), sprint.goal(), tasks);
        db.sql("UPDATE sprints SET status = 'TERMINE' WHERE id = :id").param("id", id).update();
        TimelineController.record(db, sprint.projectId(), "Sprint clôturé · " + sprint.goal(), user);
        db.sql("INSERT INTO sprint_closures (sprint_id, payload) VALUES (:id, :payload)")
            .param("id", id).param("payload", json.writeValueAsString(event)).update();
        return event;
    }

    record Sprint(UUID projectId, String goal, String status) {}
}
