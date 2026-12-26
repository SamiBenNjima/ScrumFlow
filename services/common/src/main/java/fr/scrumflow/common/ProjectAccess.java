package fr.scrumflow.common;

import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@Component
public class ProjectAccess {
    private final RestClient planning;

    ProjectAccess(@Value("${PLANNING_URL:http://planning:8080}") String url) {
        planning = RestClient.create(url);
    }

    public void requireProject(UUID id, String token) {
        require("/api/v1/projects/{id}", id, token);
    }

    private record ProjectState(boolean archived) {}

    public void requireEditableProject(UUID id, String token) {
        try {
            var project = planning.get().uri("/api/v1/projects/{id}", id)
                .header(HttpHeaders.AUTHORIZATION, token).retrieve().body(ProjectState.class);
            if (project.archived()) throw new ResponseStatusException(HttpStatus.CONFLICT);
        } catch (HttpClientErrorException.NotFound e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    public void requireSprint(UUID id, String token) {
        require("/api/v1/sprints/{id}/selection", id, token);
    }

    public void requireClosure(UUID id, String token) {
        require("/api/v1/sprints/{id}/closure", id, token);
    }

    private void require(String route, UUID id, String token) {
        try {
            planning.get().uri(route, id)
                .header(HttpHeaders.AUTHORIZATION, token).retrieve().toBodilessEntity();
        } catch (HttpClientErrorException.NotFound e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }
}
