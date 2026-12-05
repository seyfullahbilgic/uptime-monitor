#!/usr/bin/env bash
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv api_password POSTGRES_PASSWORD
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
CREATE ROLE uptimewatch_api LOGIN NOINHERIT PASSWORD :'api_password';
GRANT service_role TO uptimewatch_api;
GRANT USAGE ON SCHEMA public TO service_role;
SQL
