ALTER TABLE budgets ADD COLUMN closed boolean NOT NULL DEFAULT false;
CREATE TABLE budget_lines (
    project_id uuid NOT NULL REFERENCES budgets(project_id),
    category text NOT NULL,
    planned numeric(15,3) NOT NULL CHECK (planned >= 0),
    PRIMARY KEY (project_id, category)
);
CREATE TABLE budget_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES budgets(project_id),
    closed boolean NOT NULL,
    author text NOT NULL,
    reason text NOT NULL,
    occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE receipts (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES budgets(project_id),
    filename text NOT NULL,
    content_type text NOT NULL,
    contents bytea NOT NULL
);
ALTER TABLE expenses ADD COLUMN expense_date date,
    ADD COLUMN author text NOT NULL DEFAULT 'Import',
    ADD COLUMN invoice text,
    ADD COLUMN paid boolean NOT NULL DEFAULT false,
    ADD COLUMN receipt_id uuid REFERENCES receipts(id),
    ADD COLUMN cancelled boolean NOT NULL DEFAULT false,
    ADD COLUMN version integer NOT NULL DEFAULT 0;
UPDATE expenses SET expense_date=(created_at AT TIME ZONE 'UTC')::date;
ALTER TABLE expenses ADD CONSTRAINT paid_invoice CHECK (NOT paid OR invoice IS NOT NULL);
CREATE UNIQUE INDEX invoice_per_project ON expenses(project_id, lower(invoice)) WHERE NOT cancelled;
CREATE INDEX expenses_by_date ON expenses(project_id, expense_date DESC);
CREATE TABLE expense_changes (
    expense_id uuid NOT NULL REFERENCES expenses(id),
    version integer NOT NULL,
    author text NOT NULL,
    reason text NOT NULL,
    previous jsonb NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (expense_id, version)
);
