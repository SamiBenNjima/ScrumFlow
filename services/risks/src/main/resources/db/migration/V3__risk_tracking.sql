ALTER TABLE risks ADD COLUMN owner_id uuid,
    ADD COLUMN due_date date,
    ADD COLUMN in_treatment boolean NOT NULL DEFAULT false,
    ADD COLUMN revision integer NOT NULL DEFAULT 0,
    ADD CONSTRAINT risk_state CHECK (NOT (closed AND in_treatment));

CREATE TABLE mitigation_steps (
    id uuid PRIMARY KEY,
    risk_id uuid NOT NULL REFERENCES risks(id),
    title text NOT NULL,
    done boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mitigation_risk ON mitigation_steps(risk_id, created_at);

CREATE TABLE risk_assessments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    risk_id uuid NOT NULL REFERENCES risks(id),
    previous_probability integer,
    previous_impact integer,
    probability integer NOT NULL CHECK (probability BETWEEN 1 AND 5),
    impact integer NOT NULL CHECK (impact BETWEEN 1 AND 5),
    reason text NOT NULL,
    author text NOT NULL,
    assessed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assessment_risk ON risk_assessments(risk_id, id DESC);

INSERT INTO risk_assessments (risk_id,probability,impact,reason,author)
SELECT id,probability,impact,'Évaluation à la mise en service du suivi','Import' FROM risks;
