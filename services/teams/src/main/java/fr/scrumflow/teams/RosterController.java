package fr.scrumflow.teams;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/teams/{teamId}")
@ResponseStatus(HttpStatus.NO_CONTENT)
class RosterController {
    private final JdbcClient db;
    private final RestClient planning;
    private final RestClient artifacts;

    RosterController(JdbcClient db, @Value("${PLANNING_URL:http://planning:8080}") String planningUrl,
                     @Value("${ARTIFACTS_URL:http://artifacts:8080}") String artifactsUrl) {
        this.db = db;
        planning = RestClient.create(planningUrl);
        artifacts = RestClient.create(artifactsUrl);
    }

    @PostMapping("/members/{userId}/link")
    @Transactional
    void link(@PathVariable UUID teamId, @PathVariable UUID userId, JwtAuthenticationToken auth) {
        lock(teamId);
        var jwt = auth.getToken();
        String role = db.sql("SELECT role FROM members WHERE team_id=:team AND user_id=:user")
            .param("team", teamId).param("user", userId).query(String.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (auth.getAuthorities().stream().noneMatch(a -> a.getAuthority().equals("ROLE_" + role))) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        }
        int linked = db.sql("""
            UPDATE members SET subject=:subject, account=:account
            WHERE team_id=:team AND user_id=:user AND subject IS NULL
            AND NOT EXISTS (SELECT 1 FROM members WHERE team_id=:team AND subject=:subject)
            """).param("team", teamId).param("user", userId).param("subject", jwt.getSubject())
            .param("account", jwt.getClaimAsString("preferred_username")).update();
        if (linked == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    @DeleteMapping("/members/{userId}/link")
    void unlink(@PathVariable UUID teamId, @PathVariable UUID userId, Authentication auth) {
        db.sql("""
            UPDATE members SET subject=NULL, account=NULL
            WHERE team_id=:team AND user_id=:user AND subject=:subject
            """).param("team", teamId).param("user", userId).param("subject", auth.getName()).update();
    }

    record Period(LocalDate starts, LocalDate ends) {}

    @PostMapping("/members/{userId}/absences")
    @Transactional
    void absent(@PathVariable UUID teamId, @PathVariable UUID userId, @RequestBody Period period) {
        if (period.starts() == null || period.ends() == null || period.ends().isBefore(period.starts())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        lock(teamId);
        requireMember(teamId, userId);
        int added = db.sql("""
            INSERT INTO absences (id, team_id, user_id, starts, ends)
            SELECT :id, :team, :user, :starts, :ends WHERE NOT EXISTS (
                SELECT 1 FROM absences WHERE team_id=:team AND user_id=:user
                AND starts <= :ends AND ends >= :starts)
            """).param("id", UUID.randomUUID()).param("team", teamId).param("user", userId)
            .param("starts", period.starts()).param("ends", period.ends()).update();
        if (added == 0) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    @DeleteMapping("/members/{userId}/absences/{id}")
    void cancel(@PathVariable UUID teamId, @PathVariable UUID userId, @PathVariable UUID id) {
        db.sql("DELETE FROM absences WHERE team_id=:team AND user_id=:user AND id=:id")
            .param("team", teamId).param("user", userId).param("id", id).update();
    }

    record Transfer(UUID replacementId) {}

    @PostMapping("/members/{userId}/remove")
    @Transactional
    void remove(@PathVariable UUID teamId, @PathVariable UUID userId, @RequestBody Transfer input) {
        lock(teamId);
        requireMember(teamId, userId);
        UUID replacement = input.replacementId();
        if (replacement != null) {
            if (replacement.equals(userId)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            requireMember(teamId, replacement);
            db.sql("UPDATE assignments SET user_id=:next WHERE team_id=:team AND user_id=:user")
                .param("team", teamId).param("user", userId).param("next", replacement).update();
        } else if (db.sql("SELECT EXISTS(SELECT 1 FROM assignments WHERE team_id=:team AND user_id=:user)")
                .param("team", teamId).param("user", userId).query(Boolean.class).single()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        db.sql("DELETE FROM members WHERE team_id=:team AND user_id=:user")
            .param("team", teamId).param("user", userId).update();
    }

    record Assignment(UUID projectId, UUID userId) {}
    record Project(UUID teamId, boolean archived) {}
    record Backlog(Sprint activeSprint) {}
    record Sprint(Details details) {}
    record Details(UUID id) {}
    record Board(boolean frozen, List<Task> tasks) {}
    record Task(UUID id, String status) {}

    @PostMapping("/tasks/{taskId}")
    @Transactional
    void assign(@PathVariable UUID teamId, @PathVariable UUID taskId, @RequestBody Assignment input,
                @RequestHeader("Authorization") String token) {
        if (input.projectId() == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        String path = "/api/v1/projects/" + input.projectId();
        try {
            Project project = planning.get().uri(path).header("Authorization", token).retrieve().body(Project.class);
            if (!teamId.equals(project.teamId()) || project.archived()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            }
            Backlog backlog = planning.get().uri(path + "/stories").header("Authorization", token)
                .retrieve().body(Backlog.class);
            if (backlog.activeSprint() == null) throw new ResponseStatusException(HttpStatus.CONFLICT);
            Board board = artifacts.get().uri("/api/v1/sprints/{id}/board", backlog.activeSprint().details().id())
                .header("Authorization", token).retrieve().body(Board.class);
            if (board.frozen() || board.tasks().stream().noneMatch(t -> t.id().equals(taskId) && !t.status().equals("TERMINE"))) {
                throw new ResponseStatusException(HttpStatus.CONFLICT);
            }
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        lock(teamId);
        if (input.userId() == null) {
            db.sql("DELETE FROM assignments WHERE team_id=:team AND task_id=:task")
                .param("team", teamId).param("task", taskId).update();
        } else {
            requireMember(teamId, input.userId());
            db.sql("""
                INSERT INTO assignments (team_id, task_id, user_id) VALUES (:team, :task, :user)
                ON CONFLICT (team_id, task_id) DO UPDATE SET user_id=excluded.user_id
                """).param("team", teamId).param("task", taskId).param("user", input.userId()).update();
        }
    }

    private void lock(UUID teamId) {
        db.sql("SELECT id FROM teams WHERE id=:team FOR UPDATE").param("team", teamId)
            .query(UUID.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private void requireMember(UUID teamId, UUID userId) {
        db.sql("SELECT user_id FROM members WHERE team_id=:team AND user_id=:user")
            .param("team", teamId).param("user", userId).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }
}
