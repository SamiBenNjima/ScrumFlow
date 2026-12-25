package fr.scrumflow.teams;

import java.time.LocalDate;
import java.util.List;
import org.springframework.transaction.annotation.Transactional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/teams/{teamId}")
class TeamController {
    private final JdbcClient db;

    TeamController(JdbcClient db) {
        this.db = db;
    }

    @GetMapping
    @Transactional(readOnly = true)
    Team team(@PathVariable UUID teamId) {
        String name = db.sql("SELECT name FROM teams WHERE id = :id")
            .param("id", teamId).query(String.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        var members = db.sql("""
            SELECT user_id, name, role, availability_percent, subject, account
            FROM members WHERE team_id = :id ORDER BY name
            """).param("id", teamId).query(Member.class).list();
        var absences = db.sql("SELECT id, user_id, starts, ends FROM absences WHERE team_id=:id ORDER BY starts")
            .param("id", teamId).query(Absence.class).list();
        var assignments = db.sql("SELECT task_id, user_id FROM assignments WHERE team_id=:id")
            .param("id", teamId).query(Assignment.class).list();
        return new Team(teamId, name, members, absences, assignments);
    }

    @PostMapping("/members")
    @ResponseStatus(HttpStatus.CREATED)
    Member add(@PathVariable UUID teamId, @RequestBody NewMember input) {
        if (input.name() == null || input.name().isBlank() || input.name().length() > 100
                || !List.of("DEV", "SM", "PO").contains(String.valueOf(input.role()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        if (db.sql("SELECT id FROM teams WHERE id=:id").param("id", teamId).query(UUID.class).optional().isEmpty()) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
        return db.sql("""
            INSERT INTO members (team_id, user_id, name, role, availability_percent)
            VALUES (:team, :id, :name, :role, 100) RETURNING user_id, name, role, availability_percent, subject, account
            """).param("team", teamId).param("id", UUID.randomUUID()).param("name", input.name().strip())
            .param("role", input.role()).query(Member.class).single();
    }

    record NewMember(String name, String role) {}

    @PatchMapping("/members/{userId}")
    Member update(@PathVariable UUID teamId, @PathVariable UUID userId,
                  @RequestBody Availability body) {
        Integer percent = body.availabilityPercent();
        if (percent == null || percent < 0 || percent > 100 ||
                (body.role() != null && !List.of("DEV", "SM", "PO").contains(body.role()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return db.sql("""
            UPDATE members SET availability_percent = :percent, role = COALESCE(:role, role)
            WHERE team_id = :team AND user_id = :user
            RETURNING user_id, name, role, availability_percent, subject, account
            """).param("role", body.role()).param("percent", percent).param("team", teamId).param("user", userId)
            .query(Member.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    record Team(UUID id, String name, List<Member> members, List<Absence> absences, List<Assignment> assignments) {}
    record Member(UUID userId, String name, String role, int availabilityPercent, String subject, String account) {}
    record Absence(UUID id, UUID userId, LocalDate starts, LocalDate ends) {}
    record Assignment(UUID taskId, UUID userId) {}
    record Availability(Integer availabilityPercent, String role) {}
}
