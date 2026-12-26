ALTER TABLE stakeholders ADD COLUMN phone text,
    ADD COLUMN next_contact date,
    ADD COLUMN archived boolean NOT NULL DEFAULT false;

CREATE TABLE exchanges (
    id uuid PRIMARY KEY,
    stakeholder_id uuid NOT NULL REFERENCES stakeholders(id),
    exchanged_on date NOT NULL,
    channel text NOT NULL,
    notes text NOT NULL,
    author text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE expectations (
    id uuid PRIMARY KEY,
    stakeholder_id uuid NOT NULL REFERENCES stakeholders(id),
    description text NOT NULL,
    feature text NOT NULL,
    story_id uuid,
    story_title text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX exchanges_contact ON exchanges(stakeholder_id);
CREATE INDEX expectations_contact ON expectations(stakeholder_id);
