\getenv password POSTGRES_PASSWORD
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', service, :'password')
FROM unnest(ARRAY['teams', 'stakeholders', 'artifacts', 'reporting', 'resources', 'finance', 'risks', 'deliverables']) service
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = service)
\gexec
SELECT format('CREATE DATABASE %I OWNER %I', service, service)
FROM unnest(ARRAY['teams', 'stakeholders', 'artifacts', 'reporting', 'resources', 'finance', 'risks', 'deliverables']) service
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = service)
\gexec
