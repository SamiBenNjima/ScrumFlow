package fr.scrumflow.reporting;

import fr.scrumflow.common.ProjectAccess;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/sprints/{id}")
class ReviewController {
    private final JdbcClient db;
    private final ProjectAccess planning;

    ReviewController(JdbcClient db, ProjectAccess planning) {
        this.db = db;
        this.planning = planning;
    }

    @GetMapping("/review")
    Review review(@PathVariable UUID id, @RequestHeader("Authorization") String token) {
        planning.requireSprint(id, token);
        var notes = db.sql("SELECT notes, author FROM retrospectives WHERE sprint_id=:id")
            .param("id", id).query(Notes.class).optional().orElse(new Notes("", ""));
        var actions = db.sql("SELECT id, title, done FROM next_actions WHERE sprint_id=:id ORDER BY created_at, id")
            .param("id", id).query(Action.class).list();
        return new Review(notes.notes(), notes.author(), actions);
    }

    @PatchMapping("/review")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void save(@PathVariable UUID id, @RequestHeader("Authorization") String token,
              @AuthenticationPrincipal Jwt user, @RequestBody Draft input) {
        if (input.notes() == null || input.notes().length() > 4000) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        planning.requireSprint(id, token);
        db.sql("""
            INSERT INTO retrospectives (sprint_id, notes, author) VALUES (:id, :notes, :author)
            ON CONFLICT (sprint_id) DO UPDATE SET notes=excluded.notes, author=excluded.author, updated_at=now()
            """).param("id", id).param("notes", input.notes().strip())
            .param("author", user.getClaimAsString("preferred_username")).update();
    }

    @PostMapping("/actions")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void add(@PathVariable UUID id, @RequestHeader("Authorization") String token,
             @AuthenticationPrincipal Jwt user, @RequestBody NewAction input) {
        if (input.title() == null || input.title().isBlank() || input.title().length() > 250) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        planning.requireSprint(id, token);
        db.sql("INSERT INTO retrospectives (sprint_id,author) VALUES (:id,:author) ON CONFLICT DO NOTHING")
            .param("id", id).param("author", user.getClaimAsString("preferred_username")).update();
        db.sql("INSERT INTO next_actions (id,sprint_id,title) VALUES (:action,:id,:title)")
            .param("action", UUID.randomUUID()).param("id", id).param("title", input.title().strip()).update();
    }

    @PatchMapping("/actions/{action}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void complete(@PathVariable UUID id, @PathVariable UUID action, @RequestBody Completion input) {
        if (input.done() == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        int count = db.sql("UPDATE next_actions SET done=:done WHERE id=:action AND sprint_id=:id")
            .param("done", input.done()).param("id", id).param("action", action).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    record Notes(String notes, String author) {}
    record Review(String notes, String author, List<Action> actions) {}
    record Action(UUID id, String title, boolean done) {}
    record Draft(String notes) {}
    record NewAction(String title) {}
    record Completion(Boolean done) {}
}
