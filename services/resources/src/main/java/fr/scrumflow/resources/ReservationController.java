package fr.scrumflow.resources;

import fr.scrumflow.common.ProjectAccess;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/projects/{projectId}/reservations")
class ReservationController {
    private final JdbcClient db;
    private final ProjectAccess projects;

    ReservationController(JdbcClient db, ProjectAccess projects) {
        this.db = db;
        this.projects = projects;
    }

    @GetMapping
    Schedule schedule(@PathVariable UUID projectId, @RequestHeader("Authorization") String token) {
        projects.requireProject(projectId, token);
        var rooms = db.sql("SELECT id, name FROM rooms ORDER BY name").query(Room.class).list();
        var reservations = db.sql("""
            SELECT r.id, r.room_id, r.starts_at, r.ends_at
            FROM reservations r WHERE r.project_id = :project ORDER BY r.starts_at
            """).param("project", projectId).query(Reservation.class).list();
        return new Schedule(rooms, reservations);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Reservation reserve(@PathVariable UUID projectId, @RequestBody Slot slot,
                        @RequestHeader("Authorization") String token) {
        if (slot.roomId() == null || slot.startsAt() == null || slot.endsAt() == null
                || !slot.endsAt().isAfter(slot.startsAt())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        projects.requireProject(projectId, token);
        // Sérialiser les demandes pour une même salle, y compris entre projets.
        db.sql("SELECT id FROM rooms WHERE id = :room FOR UPDATE")
            .param("room", slot.roomId()).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        boolean occupied = db.sql("""
            SELECT EXISTS (SELECT 1 FROM reservations WHERE room_id = :room
                AND starts_at < :end AND ends_at > :start)
            """).param("room", slot.roomId()).param("end", slot.endsAt())
            .param("start", slot.startsAt()).query(Boolean.class).single();
        if (occupied) throw new ResponseStatusException(HttpStatus.CONFLICT);
        return db.sql("""
            INSERT INTO reservations (id, project_id, room_id, starts_at, ends_at)
            VALUES (:id, :project, :room, :start, :end)
            RETURNING id, room_id, starts_at, ends_at
            """).param("id", UUID.randomUUID()).param("project", projectId).param("room", slot.roomId())
            .param("start", slot.startsAt()).param("end", slot.endsAt()).query(Reservation.class).single();
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void cancel(@PathVariable UUID projectId, @PathVariable UUID id) {
        int count = db.sql("DELETE FROM reservations WHERE id=:id AND project_id=:project")
            .param("id", id).param("project", projectId).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    record Room(UUID id, String name) {}
    record Slot(UUID roomId, LocalDateTime startsAt, LocalDateTime endsAt) {}
    record Reservation(UUID id, UUID roomId, LocalDateTime startsAt, LocalDateTime endsAt) {}
    record Schedule(List<Room> rooms, List<Reservation> reservations) {}
}
