package fr.scrumflow.planning;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;

class BacklogCapacityExceeded extends RuntimeException {
    final long points;
    final int capacity;

    BacklogCapacityExceeded(long points, int capacity) {
        this.points = points;
        this.capacity = capacity;
    }
}

@RestControllerAdvice(assignableTypes = {StoryController.class, SprintController.class})
class BacklogErrors {
    record Error(String code, long points, int capacity) {}

    @ExceptionHandler(BacklogCapacityExceeded.class)
    @ResponseStatus(HttpStatus.CONFLICT)
    Error capacityExceeded(BacklogCapacityExceeded error) {
        return new Error("BACKLOG_CAPACITY_EXCEEDED", error.points, error.capacity);
    }
}
