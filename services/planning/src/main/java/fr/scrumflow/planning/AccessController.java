package fr.scrumflow.planning;

import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
class AccessController {
    private final JdbcClient db;
    private final String admin;
    private final List<String> staff;
    private final RestClient artifacts = RestClient.create("http://artifacts:8080");
    private final RestClient deliveries = RestClient.create("http://deliverables:8080");

    AccessController(JdbcClient db, @Value("${SCRUMFLOW_ADMIN:}") String admin,
                     @Value("${SCRUMFLOW_STAFF:}") String staff) {
        this.db = db;
        this.admin = admin;
        this.staff = List.of(staff.split(","));
    }

    boolean administrator(Jwt user) {
        return !admin.isBlank() && admin.equalsIgnoreCase(user.getClaimAsString("email"))
            && Boolean.TRUE.equals(user.getClaimAsBoolean("email_verified"));
    }

    static String session(Jwt user) {
        String sid = user.getClaimAsString("sid");
        return sid == null ? user.getClaimAsString("session_state") : sid;
    }

    @GetMapping("/api/v1/internal/access")
    ResponseEntity<Void> check(@AuthenticationPrincipal Jwt user, @RequestHeader("X-Target") String target,
                               @RequestHeader("X-Verb") String method, @RequestHeader("User-Agent") String device) {
        String email = user.getClaimAsString("email");
        String subject = user.getSubject();
        if (email == null || !Boolean.TRUE.equals(user.getClaimAsBoolean("email_verified")) || session(user) == null) {
            return denied();
        }
        email = email.toLowerCase(Locale.ROOT);
        db.sql("""
            INSERT INTO accounts (subject,email,username,full_access) VALUES (:subject,:email,:name,:full)
            ON CONFLICT (subject) DO UPDATE SET email=excluded.email,username=excluded.username
            WHERE accounts.email<>excluded.email OR accounts.username<>excluded.username
            """).param("subject", subject).param("email", email).param("name", user.getClaimAsString("preferred_username"))
            .param("full", administrator(user) || staff.contains(email)).update();
        var account = db.sql("SELECT enabled,full_access FROM accounts WHERE subject=:subject AND email=:email")
            .param("subject", subject).param("email", email).query(Access.class).optional();
        if (account.isEmpty() || !account.get().enabled()) return denied();
        int updated = db.sql("""
            INSERT INTO account_sessions (subject,session_id,expires_at,device)
            VALUES (:subject,:sid,:expiry,:device)
            ON CONFLICT (subject,session_id) DO UPDATE SET last_seen=now(),expires_at=excluded.expires_at
            WHERE NOT account_sessions.revoked
            """).param("subject", subject).param("sid", session(user))
            .param("expiry", java.sql.Timestamp.from(user.getExpiresAt())).param("device", device.substring(0, Math.min(250, device.length()))).update();
        if (updated == 0) return denied();
        String path = target.split("\\?", 2)[0];
        if (path.contains("%") || path.contains("..") || path.contains("//") || path.contains(";")) return denied();
        if (path.startsWith("/api/v1/account/admin/") && !administrator(user)) return denied();
        if (account.get().fullAccess()) return allowed("*");
        var projects = db.sql("""
            SELECT p.id,p.team_id FROM projects p JOIN project_access x ON x.project_id=p.id WHERE x.subject=:subject
            """).param("subject", subject).query(Project.class).list();
        if (path.equals("/api/v1/account") || path.startsWith("/api/v1/account/accept/") || path.startsWith("/api/v1/account/sessions/")) {
            return allowed("none");
        }
        if (path.equals("/api/v1/projects") && method.equals("GET")) return allowed("none");
        if (projects.isEmpty()) return denied();
        if (path.equals("/api/v1/teams") && method.equals("GET")) {
            return allowed(String.join(",", projects.stream().map(p -> p.teamId().toString()).distinct().toList()));
        }
        if (path.equals("/api/v1/rooms") && method.equals("GET")) return allowed("none");
        String[] parts = path.split("/");
        if (parts.length < 5 || !parts[1].equals("api") || !parts[2].equals("v1")) return denied();
        try {
            UUID id = UUID.fromString(parts[4]);
            if (parts[3].equals("teams")) {
                boolean ownTeam = projects.stream().anyMatch(p -> p.teamId().equals(id));
                return ownTeam && (method.equals("GET") || path.endsWith("/link")) ? allowed("none") : denied();
            }
            UUID project = switch (parts[3]) {
                case "projects" -> id;
                case "sprints" -> sprintProject(id);
                case "tasks" -> sprintProject(resolve(artifacts, "tasks", id, user));
                case "deliverables" -> resolve(deliveries, "deliverables", id, user);
                default -> null;
            };
            return projects.stream().anyMatch(p -> p.id().equals(project)) ? allowed("none") : denied();
        } catch (IllegalArgumentException | RestClientException e) {
            return denied();
        }
    }

    private UUID resolve(RestClient client, String resource, UUID id, Jwt user) {
        return client.get().uri("/api/v1/internal/" + resource + "/{id}/scope", id)
            .headers(h -> h.setBearerAuth(user.getTokenValue())).retrieve().body(UUID.class);
    }

    private UUID sprintProject(UUID id) {
        return db.sql("SELECT project_id FROM sprints WHERE id=:id").param("id", id).query(UUID.class).optional().orElse(null);
    }

    private ResponseEntity<Void> denied() { return ResponseEntity.status(HttpStatus.FORBIDDEN).build(); }
    private ResponseEntity<Void> allowed(String teams) { return ResponseEntity.noContent().header("X-Teams", teams).build(); }
    record Access(boolean enabled, boolean fullAccess) {}
    record Project(UUID id, UUID teamId) {}
}
