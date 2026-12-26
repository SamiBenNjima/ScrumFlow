package fr.scrumflow.risks;

import fr.scrumflow.common.ProjectAccess;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/risks")
class RiskController {
    private final JdbcClient db;
    private final ProjectAccess projects;
    private final RestClient planning = RestClient.create("http://planning:8080");
    private final RestClient teams = RestClient.create("http://teams:8080");

    RiskController(JdbcClient db, ProjectAccess projects) {
        this.db = db;
        this.projects = projects;
    }

    @GetMapping
    List<Risk> list(@PathVariable UUID projectId, @RequestHeader("Authorization") String token) {
        projects.requireProject(projectId, token);
        return db.sql("""
            SELECT * FROM risks
            WHERE project_id = :project ORDER BY score DESC, description
            """).param("project", projectId).query(Risk.class).list();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Risk add(@PathVariable UUID projectId, @RequestBody Input input, @RequestHeader("Authorization") String token,
             @AuthenticationPrincipal Jwt user) {
        if (input.description() == null || input.description().isBlank() || input.description().length() > 500
                || !valid(input.probability()) || !valid(input.impact())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        projects.requireProject(projectId, token);
        validateOwner(projectId, input.ownerId(), token);
        Risk risk = db.sql("""
            INSERT INTO risks (id, project_id, description, probability, impact, owner_id, due_date)
            VALUES (:id, :project, :description, :probability, :impact, :owner, :due)
            RETURNING *
            """).param("id", UUID.randomUUID()).param("project", projectId)
            .param("description", input.description().strip()).param("probability", input.probability())
            .param("impact", input.impact()).param("owner", input.ownerId()).param("due", input.dueDate())
            .query(Risk.class).single();
        log(risk, null, "Déclaration initiale", user);
        return risk;
    }

    private boolean valid(Integer value) {
        return value != null && value >= 1 && value <= 5;
    }

    record Project(UUID teamId, boolean archived) {}
    record Team(List<Member> members) {}
    record Member(UUID userId) {}

    private Project project(UUID projectId, String token) {
        try {
            return planning.get().uri("/api/v1/projects/{id}", projectId)
                .header("Authorization", token).retrieve().body(Project.class);
        } catch (HttpClientErrorException.NotFound e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    private void validateOwner(UUID projectId, UUID owner, String token) {
        if (owner == null) return;
        var project = project(projectId, token);
        try {
            var team = teams.get().uri("/api/v1/teams/{id}", project.teamId())
                .header("Authorization", token).retrieve().body(Team.class);
            if (team.members().stream().noneMatch(m -> owner.equals(m.userId()))) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            }
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    record Input(String description, Integer probability, Integer impact, UUID ownerId, LocalDate dueDate) {}
    record Action(String mitigation, boolean closed, Boolean inTreatment, UUID ownerId, LocalDate dueDate, Integer revision) {}
    record Risk(UUID id, String description, int probability, int impact, int score, String mitigation,
                boolean closed, boolean inTreatment, UUID ownerId, LocalDate dueDate, int revision) {}

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void delete(@PathVariable UUID projectId, @PathVariable UUID id,
                @RequestParam(required = false) Integer revision, @RequestHeader("Authorization") String token) {
        if (project(projectId, token).archived()) throw new ResponseStatusException(HttpStatus.CONFLICT);
        lock(projectId, id, revision);
        db.sql("DELETE FROM mitigation_steps WHERE risk_id=:id").param("id", id).update();
        db.sql("DELETE FROM risk_assessments WHERE risk_id=:id").param("id", id).update();
        db.sql("DELETE FROM risks WHERE id=:id AND project_id=:project")
            .param("id", id).param("project", projectId).update();
    }

    @PatchMapping("/{id}")
    @Transactional
    Risk update(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Action input,
                @RequestHeader("Authorization") String token) {
        if (input.mitigation() == null || input.mitigation().isBlank() || input.mitigation().length() > 1000
                || input.closed() && Boolean.TRUE.equals(input.inTreatment())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        var current = lock(projectId, id, input.revision());
        boolean legacy = input.revision() == null;
        UUID owner = legacy ? current.ownerId() : input.ownerId();
        LocalDate due = legacy ? current.dueDate() : input.dueDate();
        if (!java.util.Objects.equals(owner, current.ownerId())) validateOwner(projectId, owner, token);
        if (input.closed() && db.sql("SELECT EXISTS (SELECT 1 FROM mitigation_steps WHERE risk_id=:id AND NOT done)")
                .param("id", id).query(Boolean.class).single()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        return db.sql("""
            UPDATE risks SET mitigation=:plan, closed=:closed, in_treatment=:treatment,
                owner_id=:owner, due_date=:due, revision=revision+1 WHERE id=:id RETURNING *
            """).param("plan", input.mitigation().strip()).param("closed", input.closed())
            .param("treatment", !input.closed() && (legacy ? current.inTreatment() : Boolean.TRUE.equals(input.inTreatment())))
            .param("owner", owner).param("due", due).param("id", id).query(Risk.class).single();
    }

    private Risk lock(UUID projectId, UUID id, Integer revision) {
        var risk = db.sql("SELECT * FROM risks WHERE id=:id AND project_id=:project FOR UPDATE")
            .param("id", id).param("project", projectId).query(Risk.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (revision != null && risk.revision() != revision) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return risk;
    }

    private void requireOpen(UUID projectId, UUID id) {
        if (lock(projectId, id, null).closed()) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    record Assessment(Integer probability, Integer impact, String reason, Integer revision) {}
    record History(Integer previousProbability, Integer previousImpact, int probability, int impact,
                   String author, String reason, OffsetDateTime assessedAt) {}

    @PostMapping("/{id}/assessments")
    @Transactional
    @ResponseStatus(HttpStatus.CREATED)
    Risk assess(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Assessment input,
                @AuthenticationPrincipal Jwt user) {
        if (!valid(input.probability()) || !valid(input.impact()) || input.revision() == null
                || input.reason() == null || input.reason().isBlank() || input.reason().length() > 500) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        Risk previous = lock(projectId, id, input.revision());
        if (previous.closed()) throw new ResponseStatusException(HttpStatus.CONFLICT);
        Risk updated = db.sql("""
            UPDATE risks SET probability=:probability,impact=:impact,revision=revision+1
            WHERE id=:id RETURNING *
            """).param("id", id).param("probability", input.probability()).param("impact", input.impact())
            .query(Risk.class).single();
        log(updated, previous, input.reason().strip(), user);
        return updated;
    }

    private void log(Risk risk, Risk previous, String reason, Jwt user) {
        db.sql("""
            INSERT INTO risk_assessments (risk_id,previous_probability,previous_impact,probability,impact,reason,author)
            VALUES (:id,:oldProbability,:oldImpact,:probability,:impact,:reason,:author)
            """).param("id", risk.id()).param("oldProbability", previous == null ? null : previous.probability())
            .param("oldImpact", previous == null ? null : previous.impact()).param("probability", risk.probability())
            .param("impact", risk.impact()).param("reason", reason)
            .param("author", user.getClaimAsString("preferred_username")).update();
    }

    @GetMapping("/{id}/assessments")
    List<History> history(@PathVariable UUID projectId, @PathVariable UUID id) {
        return db.sql("""
            SELECT a.* FROM risk_assessments a JOIN risks r ON r.id=a.risk_id
            WHERE r.id=:id AND r.project_id=:project ORDER BY a.id DESC
            """).param("id", id).param("project", projectId).query(History.class).list();
    }

    record Step(UUID id, String title, boolean done) {}
    record NewStep(String title) {}
    record Completion(Boolean done) {}

    @GetMapping("/{id}/steps")
    List<Step> steps(@PathVariable UUID projectId, @PathVariable UUID id) {
        return db.sql("""
            SELECT s.* FROM mitigation_steps s JOIN risks r ON r.id=s.risk_id
            WHERE r.id=:id AND r.project_id=:project ORDER BY s.created_at,s.id
            """).param("id", id).param("project", projectId).query(Step.class).list();
    }

    @PostMapping("/{id}/steps")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void addStep(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody NewStep step) {
        if (step.title() == null || step.title().isBlank() || step.title().length() > 250) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        requireOpen(projectId, id);
        db.sql("INSERT INTO mitigation_steps (id,risk_id,title) VALUES (:step,:risk,:title)")
            .param("step", UUID.randomUUID()).param("risk", id).param("title", step.title().strip()).update();
    }

    @PatchMapping("/{id}/steps/{step}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void complete(@PathVariable UUID projectId, @PathVariable UUID id, @PathVariable UUID step, @RequestBody Completion input) {
        if (input.done() == null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        requireOpen(projectId, id);
        int count = db.sql("UPDATE mitigation_steps SET done=:done WHERE id=:step AND risk_id=:risk")
            .param("done", input.done()).param("step", step).param("risk", id).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    @DeleteMapping("/{id}/steps/{step}")
    @Transactional
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void remove(@PathVariable UUID projectId, @PathVariable UUID id, @PathVariable UUID step) {
        requireOpen(projectId, id);
        int count = db.sql("DELETE FROM mitigation_steps WHERE id=:step AND risk_id=:risk")
            .param("step", step).param("risk", id).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }
}
