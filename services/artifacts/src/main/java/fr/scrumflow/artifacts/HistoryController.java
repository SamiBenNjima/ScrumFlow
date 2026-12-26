package fr.scrumflow.artifacts;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/sprints/{id}/history")
class HistoryController {
    private final JdbcClient db;

    HistoryController(JdbcClient db) {
        this.db = db;
    }

    @GetMapping
    @Transactional(readOnly = true)
    History history(@PathVariable UUID id) {
        boolean frozen = db.sql("SELECT frozen FROM boards WHERE sprint_id=:id").param("id", id)
            .query(Boolean.class).optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        var days = db.sql("""
            WITH periods AS (
                SELECT day, committed, delivered, lead(day) OVER (ORDER BY day) AS next_day
                FROM sprint_progress WHERE sprint_id=:id
            )
            SELECT day + offset_days AS day, committed, delivered
            FROM periods CROSS JOIN LATERAL generate_series(0,
                coalesce(next_day - day - 1, CASE WHEN :frozen THEN 0 ELSE CURRENT_DATE - day END)
            ) AS offset_days ORDER BY 1
            """).param("id", id).param("frozen", frozen).query(Day.class).list();
        var obstacles = db.sql("""
            SELECT title, description, raised_on, resolved_on FROM task_obstacles
            WHERE sprint_id=:id ORDER BY raised_on DESC, id DESC
            """).param("id", id).query(Obstacle.class).list();
        return new History(days, obstacles);
    }

    record Day(LocalDate day, int committed, int delivered) {}
    record Obstacle(String title, String description, LocalDate raisedOn, LocalDate resolvedOn) {}
    record History(List<Day> days, List<Obstacle> obstacles) {}
}
