-- One-time setup of the two database roles. Run as the database admin
-- (the managed provider's admin user), NOT as the app. See docs/DATABASE.md.
--
--   psql "$ADMIN_DATABASE_URL" -v db=somatrix -f scripts/db/roles.sql
--
-- Passwords are NOT set here. Set them afterwards with \password so they never
-- land in a file or shell history:
--   \password somatrix_migrator
--   \password somatrix_app

-- Safe to run more than once.

-- Owns the schema and runs migrations. Not a superuser.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'somatrix_migrator') THEN
    CREATE ROLE somatrix_migrator LOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'somatrix_app') THEN
    CREATE ROLE somatrix_app LOGIN;
  END IF;
END
$$;
ALTER ROLE somatrix_migrator NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

-- Used by the running app. Can read and write rows only.
ALTER ROLE somatrix_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 40;

REVOKE ALL ON DATABASE :"db" FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE :"db" TO somatrix_migrator;
GRANT CONNECT ON DATABASE :"db" TO somatrix_app;

-- Only the migrator may create objects in the schema.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO somatrix_migrator;
GRANT USAGE ON SCHEMA public TO somatrix_app;

-- Statement timeout so a runaway query cannot hold the app's connections.
ALTER ROLE somatrix_app SET statement_timeout = '15s';
ALTER ROLE somatrix_app SET idle_in_transaction_session_timeout = '30s';
