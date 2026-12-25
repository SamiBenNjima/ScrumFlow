CREATE TABLE rooms (
    id uuid PRIMARY KEY,
    name text NOT NULL UNIQUE
);
CREATE TABLE reservations (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL,
    room_id uuid NOT NULL REFERENCES rooms(id),
    starts_at timestamp NOT NULL,
    ends_at timestamp NOT NULL CHECK (ends_at > starts_at)
);
CREATE INDEX reservations_room_dates ON reservations(room_id, starts_at, ends_at);
