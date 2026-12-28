package fr.scrumflow.teams;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/teams/{teamId}/messages")
class ChatController {
    private final JdbcClient db;

    ChatController(JdbcClient db) {
        this.db = db;
    }

    record Message(long id, String author, String role, String body, OffsetDateTime sentAt) {}
    record Draft(String body) {}

    private JdbcClient.StatementSpec forMember(String sql, UUID teamId, Authentication auth) {
        var roles = auth.getAuthorities().stream().map(a -> a.getAuthority()).toList();
        return db.sql(sql).param("team", teamId).param("subject", auth.getName()).param("roles", roles);
    }

    @GetMapping
    List<Message> history(@PathVariable UUID teamId, Authentication auth) {
        var messages = forMember("""
            SELECT m.id, m.author, m.role, m.body, m.sent_at
            FROM members u LEFT JOIN team_messages m ON m.team_id=u.team_id
            WHERE u.team_id=:team AND u.subject=:subject AND 'ROLE_' || u.role IN (:roles)
            ORDER BY m.id DESC LIMIT 100
            """, teamId, auth).query((rs, row) -> new Message(rs.getLong("id"), rs.getString("author"),
                rs.getString("role"), rs.getString("body"), rs.getObject("sent_at", OffsetDateTime.class))).list();
        if (messages.isEmpty()) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        return messages.getFirst().id() == 0 ? List.of() : messages.reversed();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void send(@PathVariable UUID teamId, Authentication auth, @RequestBody Draft draft) {
        String body = draft.body() == null ? "" : draft.body().strip();
        if (body.isBlank() || body.length() > 2000 || body.indexOf(0) >= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        int inserted = forMember("""
            INSERT INTO team_messages(team_id, author, role, body)
            SELECT team_id, name, role, :body FROM members
            WHERE team_id=:team AND subject=:subject AND 'ROLE_' || role IN (:roles)
            """, teamId, auth).param("body", body).update();
        if (inserted == 0) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
    }
}
