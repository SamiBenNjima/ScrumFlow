package fr.scrumflow.common;

import java.util.List;
import java.util.UUID;

public record SprintClos(UUID sprintId, UUID projectId, String goal, List<Task> tasks) {
    public record Task(UUID storyId, String title, int points, String status) {
        public boolean completed() {
            return "TERMINE".equals(status);
        }
    }
}
