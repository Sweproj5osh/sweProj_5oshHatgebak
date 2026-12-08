# Architecture Decision Records (ADRs)

One file per decision that is expensive to change later. Every record has the same five parts: Context (the problem and
the forces), Decision (what we chose), Alternatives rejected (and why each lost), Consequences (what becomes easier, what
becomes harder), Related (the decisions it depends on). Status is Accepted unless marked otherwise. Decisions are the team's (ADR-24).

ADR-01 to ADR-12 were written by Zeyad Khaled on 4 November 2026, one question at a time, following the
eleven-question walkthrough recorded in `uml/architecture_walkthrough_decisions.md`, section 16. ADR-13 to ADR-15 were
decided on 7 November 2026, the review day of the teammates' first pull requests (section 17, P1 to P3). ADR-16 to
ADR-22 record the restructure of 25 November 2026 (`docs/archive/RESTRUCTURE_PLAN.md`). Ranked
qualities are from ADR-01.

| # | Decision |
|---|---|
| [ADR-01](ADR-01-ranked-qualities.md) | Qualities ranked: integrity, accountability, reliability and availability, security |
| [ADR-02](ADR-02-components-by-actor-actions.md) | Fourteen components found by actor/actions, not by database tables |
| [ADR-03](ADR-03-one-quantum-modular-monolith.md) | One deployable unit: a modular monolith with Clean Architecture inside, run as stateless copies |
| [ADR-04](ADR-04-assistant-second-quantum.md) | The AI Assistant is a second, separate service |
| [ADR-05](ADR-05-two-apps.md) | Two apps; only the Staff App gets a web build (superseded by ADR-18) |
| [ADR-06](ADR-06-data-ownership-and-personal-data-store.md) | One writer per table; personal data in a separate store behind pseudonyms |
| [ADR-07](ADR-07-audit-in-transaction-events-outbox.md) | Audit entry inside the transaction; in-process events with an outbox; no message broker |
| [ADR-08](ADR-08-repeatable-writes-server-clock.md) | Every write is repeatable; the server is the only clock |
| [ADR-09](ADR-09-offline-attendant-refuses.md) | An offline attendant is refused in version one |
| [ADR-10](ADR-10-append-only-hash-chained-audit-log.md) | Append-only, hash-chained audit log with scoped read access |
| [ADR-11](ADR-11-providers-behind-frozen-ports.md) | Providers sit behind ports frozen before any provider is chosen |
| [ADR-12](ADR-12-system-issued-deposit-receipt.md) | The system issues the cash-deposit receipt; the inspector confirms |
| [ADR-13](ADR-13-unit-of-work-reaches-the-modules.md) | The unit of work reaches the modules: `UnitOfWork & TableAccess`, first parameter of every cross-module write |
| [ADR-14](ADR-14-declared-audit-redaction.md) | Audit entries carry no personal data; each write declares `omit` or `replace`; F12 |
| [ADR-15](ADR-15-public-sign-in-operations.md) | Sign-in is a `public` operation kind through the single entry point, rate-limited; F13 |
| [ADR-16](ADR-16-five-area-modules.md) | Five area modules replace the fourteen module folders; F2 and F8-static dropped, F14 added |
| [ADR-17](ADR-17-one-repository-workspaces-and-docs.md) | One repository with npm workspaces; every document under `docs/` |
| [ADR-18](ADR-18-one-app-role-chosen-first.md) | One app for every role; the first screen asks the role |
| [ADR-19](ADR-19-postgresql-driver.md) | Runtime dependency: the PostgreSQL driver `pg` |
| [ADR-20](ADR-20-app-runtime-dependencies.md) | Runtime dependencies of the app: Expo, React, React Native, expo-crypto |
| [ADR-21](ADR-21-postgresql-only.md) | PostgreSQL only, through `POSTGRES_URL`; no in-memory database |
| [ADR-22](ADR-22-rest-routes-and-https.md) | Resource-style REST routes, one controller per resource, HTTPS only |
| [ADR-23](ADR-23-site-lock-on-opening.md) | The PostgreSQL ticket store locks the site while it opens a ticket |
| [ADR-24](ADR-24-the-team-decides.md) | The team decides; any other teammate's review merges a pull request |
| [ADR-25](ADR-25-admin-web-shell.md) | Mobile role screens, committee browser shell and English/Arabic interface |
| [ADR-26](ADR-26-driver-device-access.md) | Foreground location and camera scanning for drivers |
| [ADR-27](ADR-27-ownership-follows-the-work-plan.md) | Ownership follows the team work plan; small additive cross-area changes, named and reviewed |
| [ADR-28](ADR-28-scheduler-claims-each-due-time-once.md) | The scheduler claims each due time once in PostgreSQL and retries a failed one three times |
| [ADR-29](ADR-29-driver-app-contracts-badge-report-rating-alerts.md) | The driver app's missing contracts: a signed badge code, and the driver-facing part of Messages & Complaints |
| [ADR-30](ADR-30-unpaid-tickets-block-and-waiver-review.md) | Proposed: unpaid tickets block the car and the driver after 48 hours (the Chair sets the hours); more than 7 waivers a month by one member are reviewed; disputes |
| [ADR-31](ADR-31-host-edge-ends-https.md) | Proposed: the server is hosted on Railway, whose edge ends HTTPS; the server serves only requests the edge forwarded |
| [ADR-32](ADR-32-staff-reports-road-blocks-mismatches-refused-scans-site-rank.md) | Proposed: complaints go up the hierarchy; a confirmed road block closes the site to new tickets; mismatch reports; the refused-scan counter (SR9) and the chosen-site rank (SR11); the two remaining alerts. ADR-31 is the hosting proposal on its own branch |
| [ADR-33](ADR-33-app-design-kit-dependencies.md) | Proposed: the app's design kit adds safe-area insets, the Ionicons icon set and the IBM Plex Sans Arabic typeface |
| [ADR-34](ADR-34-prototype-mode.md) | Proposed: prototype mode, for development and presentations only: any one-time code and any typed site code pass; refused on a hosted or production server |
| [ADR-35](ADR-35-same-origin-committee-web.md) | Proposed: serve the exported committee web build from the server's own HTTPS origin (`/` and static bundle assets); unknown paths still answer 401 without a token |
