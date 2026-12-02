# The database: PostgreSQL through POSTGRES_URL

The system runs only against PostgreSQL (ADR-21). There is no in-memory fallback: the server, the tests and the demos
all need `POSTGRES_URL`.

## Getting a PostgreSQL
Any PostgreSQL 14 or later works.
- **Docker:** `docker compose -f db/compose.yaml up -d`, then
  `export POSTGRES_URL=postgres://sayes:sayes@localhost:5433/postgres` (host port 5433, so it never clashes with a local
  PostgreSQL on 5432).
- **A local installation** (for example Homebrew's `postgresql@14`): `export POSTGRES_URL=postgres://$USER@localhost:5432/postgres`.

`npm run demo` needs nothing set: it uses the shell's `POSTGRES_URL`, else `.env`, else starts the Docker database above
by itself (`docs/demo/DEMO.md`). `npm start` and `npm run db:migrate` read the repository's `.env` when it exists (`tsx --env-file-if-exists=.env`), so
`POSTGRES_URL` may live there instead of in the shell. Leave a variable out of `.env` rather than blank: a blank value
counts as set. Give the development server its own database (`createdb sayes_development`, then
`POSTGRES_URL=postgres://$USER@localhost:5432/sayes_development` in `.env`). `npm test` does not read `.env`: export a
`POSTGRES_URL` naming a database nobody migrated, such as `postgres`, because the append-only audit test (Z2) replays
migration 0001 on that database and fails on one that already holds migration 0003.

## Migrations
`npm run db:migrate` applies, in file-name order, every file of `db/migrations` the database has not recorded in
`foundation.schema_migrations`, each in its own transaction; a second run applies nothing. Run it as the database owner.
Migration 0005 adds what the adapters need: the `records` tables (one per module schema), the response body hash, the
rate-limit table and the outbox order. Column names never contain "name", "plate" or "phone" outside `personal_data`
(fitness function F10).

## How records are stored
A module's store reads and writes plain records through `TableAccess`. The PostgreSQL adapter
(`src/server/adapters/postgres/postgres-database.ts`) keeps each record whole, as the `json` text written, under its
key, in the `records` table of the schema its table name starts with (`personal_data.cars` goes to
`personal_data.records`); a table name with no module schema goes to `foundation.records`. `list` returns records in
the order they were first written. The audit log, the outbox, the stored answers and the rate-limit attempts have their
own tables and stores. The column tables of migrations 0002 and 0004 are not used.

## The roles
Migration 0001 creates `sayes_application`, the role the application acts as: it may insert into and read `audit_log`
and never update or delete it (ADR-10). In production `POSTGRES_URL` names a login role that is a member of
`sayes_application` and nothing more; migrations run with the owner's credentials.

## Tests
`src/server/test-support/postgres-global-setup.ts` runs once per `vitest run`: it creates a template database, applies
every migration to it, and makes sure the login role `sayes_test_application` (a member of `sayes_application`)
exists. Each test application calls `createTestDatabase()` (`src/server/test-support/postgres-test-database.ts`), which
clones the template into a fresh database and connects as that role, so every test starts empty and every audit grant
is enforced (`composeTestApplication` and `composeTestServer` in `src/server/test-support/compose-test-application.ts`
do this by default). At the end of the run every database of the run is dropped. Nothing truncates or deletes
`audit_log` rows. The two proofs that edit records underneath the log work on a test-only array copy
(`src/server/test-support/array-audit-log-store.ts`). The demos get their own databases the same way (`demo/lib.ts`).
In continuous integration a PostgreSQL service container provides the database (`.github/workflows/ci.yml`).
