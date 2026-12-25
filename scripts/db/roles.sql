-- One-time setup of the two database roles. Run as the database admin
-- (the managed provider's admin user), NOT as the app. See docs/DATABASE.md.
--
--   psql "$ADMIN_DATABASE_URL" -v db=somatrix -f scripts/db/roles.sql
--
-- Passwords are NOT set here. Set them afterwards with \password so they never
-- land in a file or shell history (docs/DATABASE.md says what to do on a
-- provider that does not support \password):
--   \password somatrix_migrator
--   \password somatrix_app
--
-- Needs PostgreSQL 16 or later. The admin does not have to be a superuser:
-- managed providers give an admin that can create roles but is not one.
-- Safe to run more than once.
\set ON_ERROR_STOP on

-- somatrix_migrator owns the schema and runs migrations.
-- somatrix_app is used by the running app: it can read and write rows only.
-- CREATE ROLE gives neither of them any special attribute.
DO $$
DECLARE
  r record;
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'somatrix_migrator') THEN
    CREATE ROLE somatrix_migrator LOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'somatrix_app') THEN
    CREATE ROLE somatrix_app LOGIN;
  END IF;

  -- Roles that existed before may have more. Take it away. Each attribute is
  -- changed only when it is set, because PostgreSQL lets only a superuser
  -- mention SUPERUSER at all; if the admin may not remove one, this fails.
  FOR r IN SELECT * FROM pg_roles WHERE rolname IN ('somatrix_migrator', 'somatrix_app') LOOP
    IF r.rolsuper THEN EXECUTE format('ALTER ROLE %I NOSUPERUSER', r.rolname); END IF;
    IF r.rolcreatedb THEN EXECUTE format('ALTER ROLE %I NOCREATEDB', r.rolname); END IF;
    IF r.rolcreaterole THEN EXECUTE format('ALTER ROLE %I NOCREATEROLE', r.rolname); END IF;
    IF r.rolreplication THEN EXECUTE format('ALTER ROLE %I NOREPLICATION', r.rolname); END IF;
    IF r.rolbypassrls THEN EXECUTE format('ALTER ROLE %I NOBYPASSRLS', r.rolname); END IF;
  END LOOP;
END
$$;
ALTER ROLE somatrix_app CONNECTION LIMIT 40;

REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db" TO somatrix_migrator;
GRANT CONNECT ON DATABASE :"db" TO somatrix_app;

-- Only the migrator may create objects in the schema. An admin that is not a
-- superuser must be allowed to act as the new owner to hand the schema over.
GRANT somatrix_migrator TO CURRENT_USER WITH INHERIT TRUE, SET TRUE;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO somatrix_migrator;
GRANT USAGE ON SCHEMA public TO somatrix_app;

-- Statement timeout so a runaway query cannot hold the app's connections.
ALTER ROLE somatrix_app SET statement_timeout = '15s';
ALTER ROLE somatrix_app SET idle_in_transaction_session_timeout = '30s';
