ALTER TABLE deliverables DROP CONSTRAINT deliverables_status_check;
ALTER TABLE deliverables ADD CHECK (status IN ('EN_ATTENTE', 'VALIDE', 'REJETE')),
    ADD COLUMN rejection_reason text;
