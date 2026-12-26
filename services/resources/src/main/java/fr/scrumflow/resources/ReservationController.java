package fr.scrumflow.resources;

import fr.scrumflow.common.ProjectAccess;
import java.time.LocalDate;
import java.time.LocalDateTime;
import fr.scrumflow.resources.RoomController.Room;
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
    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    Schedule schedule(@PathVariable UUID projectId, @RequestHeader("Authorization") String token,
                      @RequestParam(required=false) LocalDate from, @RequestParam(required=false) LocalDate to) {
        projects.requireProject(projectId, token);
        var rooms = db.sql("SELECT * FROM rooms ORDER BY name").query(Room.class).list();
        var reservations = db.sql("""
            SELECT r.id, r.room_id, r.starts_at, r.ends_at
            FROM reservations r WHERE r.project_id = :project ORDER BY r.starts_at
            """).param("project", projectId).query(Reservation.class).list();
        LocalDate start = from == null ? LocalDate.now() : from;
        LocalDate end = to == null ? start.plusDays(7) : to;
        if (!end.isAfter(start) || end.isAfter(start.plusDays(31))) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        var occupied = db.sql("""
            SELECT room_id, starts_at, ends_at FROM reservations
            WHERE project_id <> :project AND starts_at < :end AND ends_at > :start
            ORDER BY starts_at
            """).param("project", projectId).param("start", start.atStartOfDay()).param("end", end.atStartOfDay())
            .query(Occupied.class).list();
        return new Schedule(rooms, reservations, occupied);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    Reservation reserve(@PathVariable UUID projectId, @RequestBody Slot slot,
                        @RequestHeader("Authorization") String token) {
        projects.requireProject(projectId, token);
        check(slot, null);
        return db.sql("""
            INSERT INTO reservations (id, project_id, room_id, starts_at, ends_at)
            VALUES (:id, :project, :room, :start, :end)
            RETURNING id, room_id, starts_at, ends_at
            """).param("id", UUID.randomUUID()).param("project", projectId).param("room", slot.roomId())
            .param("start", slot.startsAt()).param("end", slot.endsAt()).query(Reservation.class).single();
    }

    @PatchMapping("/{id}")
    @Transactional
    Reservation move(@PathVariable UUID projectId, @PathVariable UUID id, @RequestBody Slot slot,
                     @RequestHeader("Authorization") String token) {
        projects.requireProject(projectId, token);
        db.sql("SELECT id FROM reservations WHERE id=:id AND project_id=:project FOR UPDATE")
            .param("id", id).param("project", projectId).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        check(slot, id);
        return db.sql("""
            UPDATE reservations SET room_id=:room, starts_at=:start, ends_at=:end
            WHERE id=:id AND project_id=:project RETURNING id, room_id, starts_at, ends_at
            """).param("id", id).param("project", projectId).param("room", slot.roomId())
            .param("start", slot.startsAt()).param("end", slot.endsAt()).query(Reservation.class).single();
    }

    private void check(Slot slot, UUID existing) {
        if (slot.roomId() == null || slot.startsAt() == null || slot.endsAt() == null
                || !slot.endsAt().isAfter(slot.startsAt())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        boolean available = db.sql("SELECT available FROM rooms WHERE id=:room FOR UPDATE")
            .param("room", slot.roomId()).query(Boolean.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (!available) throw new ResponseStatusException(HttpStatus.CONFLICT);
        boolean occupied = db.sql("""
            SELECT EXISTS (SELECT 1 FROM reservations WHERE room_id = :room
                AND starts_at < :end AND ends_at > :start AND id IS DISTINCT FROM :existing)
            """).param("existing", existing).param("room", slot.roomId()).param("end", slot.endsAt())
            .param("start", slot.startsAt()).query(Boolean.class).single();
        if (occupied) throw new ResponseStatusException(HttpStatus.CONFLICT);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void cancel(@PathVariable UUID projectId, @PathVariable UUID id) {
        int count = db.sql("DELETE FROM reservations WHERE id=:id AND project_id=:project")
            .param("id", id).param("project", projectId).update();
        if (count == 0) throw new ResponseStatusException(HttpStatus.NOT_FOUND);
    }

    record Occupied(UUID roomId, LocalDateTime startsAt, LocalDateTime endsAt) {}
    record Slot(UUID roomId, LocalDateTime startsAt, LocalDateTime endsAt) {}
    record Reservation(UUID id, UUID roomId, LocalDateTime startsAt, LocalDateTime endsAt) {}
    record Schedule(List<Room> rooms, List<Reservation> reservations, List<Occupied> occupied) {}
}
