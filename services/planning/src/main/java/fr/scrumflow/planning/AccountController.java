package fr.scrumflow.planning;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/account")
class AccountController {
    private final JdbcClient db;
    private final AccessController access;

    AccountController(JdbcClient db, AccessController access) {
        this.db = db;
        this.access = access;
    }

    record Profile(String phone, String avatar, String language, String timezone, boolean notifications, String theme) {}
    record Session(String sessionId, String device, OffsetDateTime lastSeen) {}
    record Invitation(UUID id, UUID projectId, String project, String email, String invitedBy, OffsetDateTime expiresAt) {}
    record Account(Profile profile, boolean administrator, boolean fullAccess, List<Session> sessions, List<Invitation> invitations) {}
    record User(String subject, String username, String email, boolean enabled, boolean fullAccess, List<UUID> projects) {}
    record Administration(List<User> users, List<Invitation> invitations) {}

    @GetMapping
    Account account(@AuthenticationPrincipal Jwt user) {
        String subject = user.getSubject();
        Profile profile = db.sql("SELECT * FROM accounts WHERE subject=:subject")
            .param("subject", subject).query(Profile.class).single();
        boolean full = db.sql("SELECT full_access FROM accounts WHERE subject=:subject")
            .param("subject", subject).query(Boolean.class).single();
        var sessions = db.sql("""
            SELECT session_id,device,last_seen FROM account_sessions
            WHERE subject=:subject AND NOT revoked AND expires_at>now() ORDER BY last_seen DESC
            """).param("subject", subject).query(Session.class).list();
        return new Account(profile, access.administrator(user), full, sessions, invitations(user.getClaimAsString("email")));
    }

    private List<Invitation> invitations(String email) {
        return db.sql("""
            SELECT i.*,p.name AS project FROM invitations i JOIN projects p ON i.project_id=p.id
            WHERE i.expires_at>now() AND (:email='' OR i.email=lower(:email)) ORDER BY i.expires_at DESC
            """).param("email", email).query(Invitation.class).list();
    }

    @PatchMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void update(@AuthenticationPrincipal Jwt user, @RequestBody Profile profile) {
        if (profile.phone() == null || !profile.phone().matches("[+0-9 ().-]{0,30}")
                || !List.of("fr", "en").contains(String.valueOf(profile.language()))
                || !List.of("light", "dark").contains(String.valueOf(profile.theme()))
                || profile.timezone() == null || !ZoneId.getAvailableZoneIds().contains(profile.timezone()) || !validAvatar(profile.avatar())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        db.sql("""
            UPDATE accounts SET phone=:phone,avatar=:avatar,language=:language,timezone=:timezone,
                notifications=:notifications,theme=:theme WHERE subject=:subject
            """).param("subject", user.getSubject()).param("phone", profile.phone()).param("avatar", profile.avatar())
            .param("language", profile.language()).param("timezone", profile.timezone())
            .param("notifications", profile.notifications()).param("theme", profile.theme()).update();
    }

    private boolean validAvatar(String avatar) {
        if (avatar == null) return true;
        String prefix = "data:image/jpeg;base64,";
        if (!avatar.startsWith(prefix) || avatar.length() > 450000) return false;
        try {
            byte[] data = Base64.getDecoder().decode(avatar.substring(prefix.length()));
            return data.length > 3 && data[0] == -1 && data[1] == -40 && data[2] == -1;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }

    @DeleteMapping("/sessions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void end(@PathVariable String id, @AuthenticationPrincipal Jwt user) {
        db.sql("UPDATE account_sessions SET revoked=true WHERE subject=:subject AND session_id=:sid")
            .param("subject", user.getSubject()).param("sid", id).update();
    }

    @GetMapping("/admin/users")
    Administration users() {
        var users = db.sql("SELECT subject,username,email,enabled,full_access FROM accounts ORDER BY username")
            .query((r,n) -> new User(r.getString("subject"), r.getString("username"), r.getString("email"),
                r.getBoolean("enabled"), r.getBoolean("full_access"), db.sql("SELECT project_id FROM project_access WHERE subject=:subject")
                    .param("subject", r.getString("subject")).query(UUID.class).list())).list();
        return new Administration(users, invitations(""));
    }

    record Invite(String email, UUID projectId) {}

    @PostMapping("/admin/invitations")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void invite(@AuthenticationPrincipal Jwt user, @RequestBody Invite invite) {
        if (invite.email() == null || !invite.email().matches("[^@\\s]+@[^@\\s]+\\.[^@\\s]+")
                || invite.email().length() > 254 || invite.projectId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        int count = db.sql("""
            INSERT INTO invitations (id,project_id,email,invited_by)
            SELECT :id,id,:email,:author FROM projects WHERE id=:project AND NOT archived
            ON CONFLICT (project_id,email) DO UPDATE SET expires_at=now()+interval '7 days',invited_by=excluded.invited_by
            """).param("id", UUID.randomUUID()).param("email", invite.email().toLowerCase(Locale.ROOT))
            .param("author", user.getClaimAsString("preferred_username")).param("project", invite.projectId()).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    @DeleteMapping("/admin/invitations/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void cancel(@PathVariable UUID id) {
        db.sql("DELETE FROM invitations WHERE id=:id").param("id", id).update();
    }

    @PostMapping("/accept/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void accept(@PathVariable UUID id, @AuthenticationPrincipal Jwt user) {
        UUID project = db.sql("""
            DELETE FROM invitations WHERE id=:id AND email=lower(:email) AND expires_at>now()
            RETURNING project_id
            """).param("id", id).param("email", user.getClaimAsString("email")).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        db.sql("INSERT INTO project_access (subject,project_id) VALUES (:subject,:project) ON CONFLICT DO NOTHING")
            .param("subject", user.getSubject()).param("project", project).update();
    }

    record Permissions(Boolean enabled, Boolean fullAccess, UUID projectId, Boolean grant) {}

    @PatchMapping("/admin/users/{subject}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void permissions(@AuthenticationPrincipal Jwt user, @PathVariable String subject, @RequestBody Permissions change) {
        if (subject.equals(user.getSubject())) throw new ResponseStatusException(HttpStatus.FORBIDDEN);
        if (change.enabled() != null) {
            db.sql("UPDATE accounts SET enabled=:enabled WHERE subject=:subject")
                .param("subject", subject).param("enabled", change.enabled()).update();
            if (!change.enabled()) db.sql("UPDATE account_sessions SET revoked=true WHERE subject=:subject")
                .param("subject", subject).update();
        }
        if (change.fullAccess() != null) {
            if (change.fullAccess() || change.projectId() != null && db.sql(
                    "SELECT full_access FROM accounts WHERE subject=:subject")
                    .param("subject", subject).query(Boolean.class).single()) {
                db.sql("DELETE FROM project_access WHERE subject=:subject").param("subject", subject).update();
            }
            db.sql("UPDATE accounts SET full_access=:full WHERE subject=:subject")
                .param("full", change.fullAccess()).param("subject", subject).update();
        }
        if (change.projectId() != null && change.grant() != null) {
            String sql = change.grant() ? "INSERT INTO project_access (subject,project_id) VALUES (:subject,:project) ON CONFLICT DO NOTHING"
                : "DELETE FROM project_access WHERE subject=:subject AND project_id=:project";
            db.sql(sql).param("subject", subject).param("project", change.projectId()).update();
        }
    }
}
