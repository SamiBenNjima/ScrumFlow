ALTER TABLE risks ADD COLUMN mitigation text NOT NULL DEFAULT '',
    ADD COLUMN closed boolean NOT NULL DEFAULT false;
