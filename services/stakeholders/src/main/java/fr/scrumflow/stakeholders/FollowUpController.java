package fr.scrumflow.stakeholders;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/stakeholders/{id}")
class FollowUpController {
    private final JdbcClient db;
    private final RestClient planning;

    FollowUpController(JdbcClient db, @Value("${PLANNING_URL:http://planning:8080}") String url) {
        this.db = db;
        this.planning = RestClient.create(url);
    }

    record Exchange(UUID id, LocalDate exchangedOn, String channel, String notes, String author) {}
    record Expectation(UUID id, String description, String feature, UUID storyId, String storyTitle) {}
    record FollowUp(List<Exchange> exchanges, List<Expectation> expectations) {}

    @GetMapping
    FollowUp read(@PathVariable UUID projectId, @PathVariable UUID id) {
        var exchanges = db.sql("""
            SELECT e.* FROM exchanges e JOIN stakeholders s ON s.id=e.stakeholder_id
            WHERE s.project_id=:project AND s.id=:id ORDER BY exchanged_on DESC, created_at DESC
            """).param("project", projectId).param("id", id).query(Exchange.class).list();
        var expectations = db.sql("""
            SELECT e.* FROM expectations e JOIN stakeholders s ON s.id=e.stakeholder_id
            WHERE s.project_id=:project AND s.id=:id ORDER BY created_at DESC
            """).param("project", projectId).param("id", id).query(Expectation.class).list();
        return new FollowUp(exchanges, expectations);
    }

    record Note(LocalDate exchangedOn, String channel, String notes) {}

    @PostMapping("/exchanges")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void exchange(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Note input,
                  JwtAuthenticationToken auth) {
        if (input.exchangedOn() == null || !List.of("E-mail", "Réunion", "Téléphone").contains(String.valueOf(input.channel()))) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        String author = auth.getToken().getClaimAsString("preferred_username");
        int added = db.sql("""
            INSERT INTO exchanges (id, stakeholder_id, exchanged_on, channel, notes, author)
            SELECT :entry, id, :date, :channel, :notes, :author FROM stakeholders
            WHERE id=:id AND project_id=:project AND NOT archived FOR UPDATE
            """).param("entry", UUID.randomUUID()).param("id", id).param("project", projectId)
            .param("date", input.exchangedOn()).param("channel", input.channel())
            .param("notes", text(input.notes(), 2000)).param("author", author == null ? auth.getName() : author).update();
        if (added == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    record Need(String description, String feature, UUID storyId) {}
    record Story(UUID id, String title) {}
    record Backlog(List<Story> stories, Sprint activeSprint) {}
    record Sprint(List<Story> stories) {}

    @PostMapping("/expectations")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void expectation(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Need input,
                     @RequestHeader("Authorization") String token) {
        String title = input.storyId() == null ? null : storyTitle(projectId, input.storyId(), token);
        int added = db.sql("""
            INSERT INTO expectations (id, stakeholder_id, description, feature, story_id, story_title)
            SELECT :entry, id, :description, :feature, :story, :title FROM stakeholders
            WHERE id=:id AND project_id=:project AND NOT archived FOR UPDATE
            """).param("entry", UUID.randomUUID()).param("id", id).param("project", projectId)
            .param("description", text(input.description(), 1000)).param("feature", text(input.feature(), 150))
            .param("story", input.storyId()).param("title", title).update();
        if (added == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    private String storyTitle(UUID projectId, UUID storyId, String token) {
        try {
            Backlog backlog = planning.get().uri("/api/v1/projects/{id}/stories", projectId)
                .header("Authorization", token).retrieve().body(Backlog.class);
            var stories = new java.util.ArrayList<>(backlog.stories());
            if (backlog.activeSprint() != null) stories.addAll(backlog.activeSprint().stories());
            return stories.stream().filter(s -> storyId.equals(s.id())).map(Story::title).findFirst()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.BAD_REQUEST));
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    private String text(String value, int limit) {
        if (value == null || value.isBlank() || value.length() > limit) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return value.strip();
    }
}
