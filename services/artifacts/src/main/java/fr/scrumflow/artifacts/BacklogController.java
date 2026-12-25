package fr.scrumflow.artifacts;

import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
class BacklogController {
    private final RestClient planning;

    BacklogController(@Value("${PLANNING_URL:http://localhost:8080}") String url) {
        planning = RestClient.create(url);
    }

    @GetMapping(value = "/api/v1/projects/{id}/backlog", produces = MediaType.APPLICATION_JSON_VALUE)
    String backlog(@PathVariable UUID id, @RequestHeader(HttpHeaders.AUTHORIZATION) String token) {
        try {
            return planning.get().uri("/api/v1/projects/{id}/stories", id)
                .header(HttpHeaders.AUTHORIZATION, token).retrieve().body(String.class);
        } catch (HttpClientErrorException.NotFound e) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        } catch (RestClientException e) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
    }
}
