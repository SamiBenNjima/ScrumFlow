CREATE TABLE budgets (
    project_id uuid PRIMARY KEY,
    initial_amount numeric(15,3) NOT NULL CHECK (initial_amount >= 0)
);
CREATE TABLE expenses (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES budgets(project_id),
    amount numeric(15,3) NOT NULL CHECK (amount > 0),
    category text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
