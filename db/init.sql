-- FRESH DATABASES ONLY. Called once by the PostgreSQL image init hook.
-- Never run this provisioning script against an existing installation.
\set ON_ERROR_STOP on
\getenv app_password DB_APP_PASSWORD
\getenv migration_password DB_MIGRATOR_PASSWORD
BEGIN;
-- CREATE ROLE deliberately fails if either name already exists: no credential overwrite.
SELECT format('CREATE ROLE shuttle_app LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', :'app_password') \gexec
SELECT format('CREATE ROLE shuttle_migrator LOGIN PASSWORD %L NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS', :'migration_password') \gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', current_database()) \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO shuttle_app, shuttle_migrator', current_database()) \gexec
ALTER SCHEMA public OWNER TO shuttle_migrator;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO shuttle_app;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA shuttle_meta AUTHORIZATION shuttle_migrator;
SET LOCAL ROLE shuttle_migrator;
\ir ../schema.sql
-- Runtime permissions reflect current controller queries and the retention job.
GRANT SELECT ON app_users, routes, schedules, service_contacts, buses, trips,
  trip_locations, occupancy_events, user_locations TO shuttle_app;
GRANT INSERT ON app_users, routes, schedules, buses, trips, trip_locations,
  occupancy_events, user_locations TO shuttle_app;
GRANT UPDATE ON trips, routes TO shuttle_app;
-- PostgreSQL FOR UPDATE SKIP LOCKED in the existing retention query requires
-- UPDATE on at least one column. Do not grant general GPS UPDATE privileges.
GRANT UPDATE (id) ON trip_locations, user_locations TO shuttle_app;
GRANT DELETE ON routes, schedules, trip_locations, user_locations TO shuttle_app;
-- No schema CREATE, TRUNCATE, ownership, role membership, or migration-ledger access.
-- New tables intentionally require explicit grants in their migration.
COMMIT;
