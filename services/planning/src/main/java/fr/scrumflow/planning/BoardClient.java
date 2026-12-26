package fr.scrumflow.planning;

import fr.scrumflow.common.SprintClos.Task;
import java.util.List;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@Component
class BoardClient {
    private final RestClient client;

    BoardClient(@Value("${ARTIFACTS_URL:http://localhost:8080}") String url) {
        client = RestClient.create(url);
    }

    void create(UUID id, List<SprintController.Story> stories, String token) {
        try {
            client.put().uri("/api/v1/internal/sprints/{id}/board", id)
                .header("Authorization", token).body(stories).retrieve().toBodilessEntity();
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    void revise(UUID id, List<SprintController.Story> previous, List<SprintController.Story> selected, String token) {
        try {
            client.patch().uri("/api/v1/internal/sprints/{id}/board", id)
                .header("Authorization", token).body(java.util.Map.of("previous", previous, "selected", selected))
                .retrieve().toBodilessEntity();
        } catch (org.springframework.web.client.HttpClientErrorException.Conflict e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }

    List<Task> freeze(UUID id, String token, Long revision) {
        try {
            String url = "/api/v1/internal/sprints/{id}/freeze";
            if (revision != null) url += "?revision=" + revision;
            Task[] tasks = client.post().uri(url, id)
                .header("Authorization", token).retrieve().body(Task[].class);
            if (tasks == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
            return List.of(tasks);
        } catch (org.springframework.web.client.HttpClientErrorException.Conflict e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }
}
