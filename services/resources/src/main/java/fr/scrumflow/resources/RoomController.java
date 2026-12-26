package fr.scrumflow.resources;

import java.util.Base64;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/v1/rooms")
class RoomController {
    private final JdbcClient db;

    RoomController(JdbcClient db) {
        this.db = db;
    }

    record Room(UUID id, String name, String location, Integer capacity, String equipment, String photo, boolean available) {}
    record Draft(String name, String location, Integer capacity, String equipment, String photo, Boolean available) {}

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Room create(@RequestBody Draft draft) {
        Room room = validate(UUID.randomUUID(), draft);
        try {
            return db.sql("""
                INSERT INTO rooms (id,name,location,capacity,equipment,photo,available)
                VALUES (:id,:name,:location,:capacity,:equipment,:photo,:available) RETURNING *
                """).paramSource(room).query(Room.class).single();
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

    @PatchMapping("/{id}")
    @Transactional
    Room update(@PathVariable UUID id, @RequestBody Draft draft) {
        Room room = validate(id, draft);
        try {
            return db.sql("""
                UPDATE rooms SET name=:name,location=:location,capacity=:capacity,equipment=:equipment,
                    photo=:photo,available=:available WHERE id=:id RETURNING *
                """).paramSource(room).query(Room.class).optional()
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        } catch (DuplicateKeyException e) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Transactional
    void delete(@PathVariable UUID id) {
        db.sql("SELECT id FROM rooms WHERE id=:id FOR UPDATE").param("id", id).query(UUID.class).optional()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        if (db.sql("SELECT EXISTS(SELECT 1 FROM reservations WHERE room_id=:id)")
                .param("id", id).query(Boolean.class).single()) {
            throw new ResponseStatusException(HttpStatus.CONFLICT);
        }
        db.sql("DELETE FROM rooms WHERE id=:id").param("id", id).update();
    }

    private Room validate(UUID id, Draft draft) {
        if (draft.name() == null || draft.name().isBlank() || draft.name().length() > 100
                || draft.location() == null || draft.location().length() > 150
                || draft.capacity() == null || draft.capacity() < 1 || draft.capacity() > 10000
                || draft.equipment() == null || draft.equipment().length() > 500
                || draft.available() == null || !validPhoto(draft.photo())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
        }
        return new Room(id, draft.name().strip(), draft.location().strip(), draft.capacity(),
            draft.equipment().strip(), draft.photo(), draft.available());
    }

    private boolean validPhoto(String photo) {
        if (photo == null || photo.matches("/rooms/(atlas|jasmin|oasis)\\.jpg")) return true;
        String prefix = "data:image/jpeg;base64,";
        if (!photo.startsWith(prefix) || photo.length() > 450000) return false;
        try {
            byte[] bytes = Base64.getDecoder().decode(photo.substring(prefix.length()));
            return bytes.length >= 3 && bytes[0] == -1 && bytes[1] == -40 && bytes[2] == -1;
        } catch (IllegalArgumentException e) {
            return false;
        }
    }
}
