CREATE TABLE accounts (
    subject text PRIMARY KEY,
    email text NOT NULL UNIQUE,
    username text NOT NULL,
    enabled boolean NOT NULL DEFAULT true,
    full_access boolean NOT NULL DEFAULT false,
    phone text NOT NULL DEFAULT '',
    avatar text,
    language text NOT NULL DEFAULT 'fr',
    timezone text NOT NULL DEFAULT 'Africa/Tunis',
    notifications boolean NOT NULL DEFAULT true,
    theme text NOT NULL DEFAULT 'light'
);
CREATE TABLE project_access (
    project_id uuid NOT NULL REFERENCES projects(id),
    subject text NOT NULL REFERENCES accounts(subject),
    PRIMARY KEY (project_id, subject)
);
CREATE TABLE invitations (
    id uuid PRIMARY KEY,
    project_id uuid NOT NULL REFERENCES projects(id),
    email text NOT NULL,
    invited_by text NOT NULL,
    expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
    UNIQUE (project_id, email)
);
CREATE TABLE account_sessions (
    subject text NOT NULL REFERENCES accounts(subject),
    session_id text NOT NULL,
    last_seen timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    device text NOT NULL,
    revoked boolean NOT NULL DEFAULT false,
    PRIMARY KEY(subject, session_id)
);
