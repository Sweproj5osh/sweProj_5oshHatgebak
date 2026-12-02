# 5osh Hatgebak

A street parking management system for Cairo: a driver scans a site code to park, pays the committee's published
price, and gets a receipt; the governorate committee stays in control of prices and licences, and every visit,
payment, price change and decision leaves a record nobody can quietly alter. Every rule that binds this repository,
with its reasons, is in [docs/rules/ARCHITECTURE_RULES.md](docs/rules/ARCHITECTURE_RULES.md); read that file first.

## Mobile app and admin web shell

Mahinour owns the interface foundation in `src/apps/mobile`. Mobile opens with a role picker. The browser opens committee sign-in. Both have an English/Arabic switch. The driver workspace includes saved cars, nearby parking, ticket history, code scanning, receipts and privacy controls. The other mode home screens are extension points for the team.

From the repository root on Node.js 24, run `npm ci` and then `npm start --workspace @5osh-hatgebak/mobile`. Open the development server on your phone or emulator. To open the admin shell in a browser, run `npm run web --workspace @5osh-hatgebak/mobile`. See the [Expo walkthrough](docs/setup/mobile-app.md) for sign-in setup and how to add a screen.

The current work plan is **Parking System Team Work Plan** in the team's `teamdocs/` folder. The old area assignments and sprint task numbers are historical. The module table below describes the repository at the restructure.

## Qualities, ranked
1. Integrity · 2. Accountability · 3. Reliability and availability · 4. Security. The lower rank gives way in a
conflict ([ADR-01](docs/adr/ADR-01-ranked-qualities.md)).

## The two deployable units
- **The main system** (this repository): one modular monolith, run as stateless copies, one PostgreSQL database.
- **The AI Assistant service**: a separate small service with its own database that calls the main system with the
  driver's own token ([ADR-04](docs/adr/ADR-04-assistant-second-quantum.md)).

## The five area modules
Business code lives in five area modules under `src/server/modules/`, one per owner (ADR-16). The fourteen components
of ADR-02 are sub-folders (or single files) inside them; another component is used through its `index.ts`. The full
table of components, public names, owners and sets is in [docs/architecture/modules.md](docs/architecture/modules.md),
and the folder map in [docs/architecture/overview.md](docs/architecture/overview.md).

| Owner | Area module (`src/server/modules/…`) and its components |
|---|---|
| The team (Area 1) | `foundation/`: `audit-log`, `scheduler`, plus the foundation: `src/server/http`, `src/server/composition`, `src/server/shared`, `src/server/adapters`, `src/server/test-support`, `src/fitness`, `db/` |
| Lino (Teammate A) (Area 2) | `identity-and-registry/`: `accounts-and-access-control`, `sites-and-areas`, `licensing-assignment-attendance` |
| Karim (Teammate B) (Area 3) | `parking-and-prices/`: `committee-prices`, `ticketing` |
| Amina (Teammate C) (Area 4) | `money-and-governance/`: `payments`, `cash-custody`, `price-history`, `approvals`, `money-check-dashboard` |
| Mahi (Teammate D) (Area 5) | `messages-and-complaints/`: `notifications`, `evidence`, `complaints-inspections-ratings` |

Since the team work plan ([docs/team/WORK_PLAN.md](docs/team/WORK_PLAN.md)), who changes a component follows the plan's
slices, not this table; the table names each component's original steward ([ADR-27](docs/adr/ADR-27-ownership-follows-the-work-plan.md)).

## Running things
```bash
npm ci                 # install (Node.js 24)
npm run typecheck      # TypeScript, strict mode: the server, and the app in src/apps/mobile (docs/setup/mobile-app.md)
npm test               # Vitest, against the PostgreSQL named by POSTGRES_URL (docs/setup/database.md)
npm run fitness        # the static fitness functions F1, F10, F11, F12, F13, F14
npm run demo           # the five presentation demos; finds or starts the database by itself (docs/demo/DEMO.md)
npx tsx src/fitness/f14-production-code-never-reaches-test-code.ts     # one fitness function alone
npm run db:migrate     # apply the migrations the database named by POSTGRES_URL lacks (as its owner)
cp .env.example .env && npm start                                      # the HTTPS entry point: POSTGRES_URL, TLS_CERT_PATH, TLS_KEY_PATH
```
Every test run needs a real PostgreSQL named by `POSTGRES_URL` (ADR-21): each test application gets its own database
cloned from a migrated template, and the run drops them at the end. `npm run db:migrate` applies the migrations a
database lacks. The database test for task Z2 (the application role cannot update or delete `audit_log`) always runs.
`npm start` stops with a clear message when `POSTGRES_URL` is missing, when PostgreSQL does not answer, when a
migration is not applied, or when the TLS certificate is missing; there is no in-memory storage to fall back on.

## How a write travels
Token (one person, one role, signed by the server) → permission table → `X-Request-Id` required → body rejected if
it carries a timestamp → body schema → repeat check (same id, same answer) → the module's handler → **one audit entry
appended by the pipeline** → events to the outbox → commit. A failed write leaves no entry and no event. Each audit
entry's id and previous hash come from the last entry, so appends are serialized across every server copy: the
PostgreSQL adapter takes `pg_advisory_xact_lock(<constant>)` inside the write's transaction before reading the last
entry and inserting the next. Module owners
register their operations as `WriteOperation` objects (see `src/server/shared/operation-contract.ts`); the audit-coverage
test (`src/server/http/audit-coverage.test.ts`) then checks every registered write automatically. A write no person
triggers (a scheduled job's run) takes the same path through the `SystemActions` port with the system as the actor;
the scheduler runs each job once per due time across every server copy (ADR-28, `docs/architecture/jobs.md`).

## Engineering rules
1. Follow the work slices in the current team plan. Import other components through their public interfaces.
2. Every write accepts a client request id; the same id twice gives the same answer and changes the database once.
3. Every write leaves exactly one audit entry, inside the same transaction; a failed write leaves none.
4. The apps hold no business rule: they display and collect; the server decides.
5. The server's clock is the only clock.
6. Nothing merges without green tests, green fitness functions and one review by another teammate (ADR-24).
7. Tests run against a real PostgreSQL; there is no in-memory storage (ADR-21).

## Where to read more
- [docs/rules/ARCHITECTURE_RULES.md](docs/rules/ARCHITECTURE_RULES.md): the binding rules, the nine lettered rules A–I, the fitness functions.
- [docs/adr/](docs/adr/README.md): the Architecture Decision Records (ADR-01 to ADR-29).
- [docs/architecture/jobs.md](docs/architecture/jobs.md): the scheduler and the jobs it runs (stale tickets, retention, outbox delivery).
- [docs/archive/TEAM_TASKS.md](docs/archive/TEAM_TASKS.md): historical sprint tasks and measurements.
- [docs/pdf/UML_Component_Architecture_V3_diagrams.pdf](docs/pdf/UML_Component_Architecture_V3_diagrams.pdf): the component diagrams.
- [AGENTS.md](AGENTS.md): instructions for AI coding agents working here.
- [docs/README.md](docs/README.md): the index of every document.
