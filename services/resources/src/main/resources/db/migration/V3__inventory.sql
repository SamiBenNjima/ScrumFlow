ALTER TABLE rooms ADD COLUMN location text NOT NULL DEFAULT '',
    ADD COLUMN capacity integer CHECK (capacity > 0),
    ADD COLUMN equipment text NOT NULL DEFAULT '',
    ADD COLUMN photo text,
    ADD COLUMN available boolean NOT NULL DEFAULT true;

UPDATE rooms SET location='Bâtiment A · 1er étage', capacity=24,
    equipment='Vidéoprojecteur, tableau blanc, Wi-Fi', photo='/rooms/atlas.jpg'
WHERE id='00000510-0000-4000-8000-000000000001';
UPDATE rooms SET location='Bâtiment A · Rez-de-chaussée', capacity=8,
    equipment='Écran, visioconférence, Wi-Fi', photo='/rooms/jasmin.jpg'
WHERE id='00000511-0000-4000-8000-000000000001';
UPDATE rooms SET location='Bâtiment B · 2e étage', capacity=16,
    equipment='16 postes, écran, réseau filaire', photo='/rooms/oasis.jpg'
WHERE id='00000512-0000-4000-8000-000000000001';
