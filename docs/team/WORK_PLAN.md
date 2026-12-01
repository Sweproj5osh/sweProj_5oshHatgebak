# Parking System: Team Work Plan

The split of the remaining work across five people, as the team agreed at the end of November 2026. Sizes are S, M and
L; each person's slice totals 22 points. This is the plan `AGENTS.md` and `docs/rules/ARCHITECTURE_RULES.md` point at for
current assignments; the sprint task sheet in `docs/archive/TEAM_TASKS.md` is the previous plan and keeps the task ids
(C6, D5, …) the code and the pull requests still cite.

## What changed
- AI features are back: the assistant service (D17), confirm-tap actions (D18), history and the 90-day purge (D19),
  the isolation proof (D20 / Z15) and frequent places (B16).
- The work is split between Mahinoor, Amina, Karim, Zeyad and Marcelino.
- Mahinoor starts the user interface first so nobody else waits on it.
- Still dropped: the real payment provider (C18). The software requirements specification (SRS) says payment stays
  simulated.

## Open question
Does "AI features" also mean the SRS's AI availability prediction and voice assistant? Only the repository's assistant
was restored. The SRS calls prediction and voice "not implemented", and they would add about 8 points.

## Decision needed: the language-model provider
The language-model provider is not chosen yet, so an Architecture Decision Record (ADR) is needed for it before
assistant work starts. It must be free-tier with no credit card (NFR16), sit behind a port (ADR-11), and `AGENTS.md`
forbids naming a provider without an ADR.

## How the user interface starts
Mahinoor delivers the scaffold before anything else, so the others are not blocked. It is:
- One Expo app with a web build, and four empty mode screens: driver, attendant, inspector (staff) and committee.
- A single `registry.ts` that lists screens as `{ key, role, title, component }`.
- Each person's screens live in `src/apps/mobile/src/features/<name>/` and add one line to the registry. That is the
  only shared file, so merge conflicts stay small.

After the scaffold, Mahinoor adds navigation, session handling, role-based modes and the Arabic/English, right-to-left
base. The camera and web ADRs are written alongside it. Until that lands, everyone else builds their server work first
and their screens as plain components using the shared client.

## The five slices

### Mahinoor: user-interface foundation and driver app (22)
Foundation, first:
- App shell, navigation, session and role-based modes (L)
- Web build, its ADR and continuous integration (M)
- Arabic/English, right-to-left and Egyptian plate entry (M)
- Driver sign-in with saved cars (S)
- Committee sign-in with password (S)

Driver screens:
- Map with free-space bands (M)
- Camera scan to open and close tickets (L)
- Pay, receipt and history (M)
- Privacy notice and erasure request (S)
- Attendant badge scan (S)
- Report, rate and notifications (L)
- Driver-journey end-to-end test (S)

### Amina: money in the field (22)
Server:
- Compose payments and add the cash tick (M)
- Corrections and cash due per shift (S+S)
- Pending-payment polling (S)
- Deposits with a system receipt (M)
- Deposit confirm/reject (M)
- Price-history read endpoints (M)
- Frequent places (S)

Screens:
- Attendant: clock in/out, own site, live open tickets (L)
- Attendant: tick cash, assisted ticket, deposit receipt (L)
- Inspector deposit confirm (S)
- Staff complaints, inspection form and road-block confirm (L)

### Karim: governance, web dashboard and assistant actions (22)
Server:
- Approvals: file, approve, reject, no self-approval, Chair-direct (L)
- Wire approvals into prices and licences, plus the reinstate request (M+S)
- Admin list endpoints: sites by zone, attendants and licences, expiring licences (M)
- Waivers (S)
- Disputes (M)

Dashboard screens:
- Sites, zones, capacity, hours and events (L)
- Prices and the approvals inbox (L)
- Attendants, licences and assignments (L)
- Assistant actions with a confirm tap, plus the chat screen (M)

### Zeyad: jobs, money check and inspector tools (22)
Server and jobs:
- Scheduler (M)
- Stale-ticket job (S)
- Retention job (M)
- Licence-expiry flag and hourly occupancy (M)
- Money check (L)
- Dashboard scope, ranking and drill-down (M)
- Far-away scan flag (S)
- Fault-containment test, continuous integration and ADRs (S)
- CSV exports (S)

Screens:
- Dashboard: money check, summary and audit-log view (L)
- Inspector mobile: priority list, plate look-up, off-site flags (M)
- Offline refusal message (S)
- Final demo script (S)

### Marcelino: feedback, evidence, notifications and the AI assistant (22)
Server:
- Notifications that never block the action (M+S)
- Photo evidence with pending upload (M)
- Complaints and misconduct reports (L)
- Inspections and road blocks (M)
- Ratings (S)
- Mismatch reports (L)
- SR9 refused-scan counter and SR11 chosen-site rank (M)

Assistant, a separate service with its own database:
- The service itself (L): takes a token and English text, answers with sites, prices, directions or ticket status, and
  says "assistant unavailable" on timeout
- History, delete and 90-day purge (M)
- Isolation proof that the main suite passes with the assistant stopped (S)

The assistant lives in its own folder and database, so Marcelino can build it without the shell. Karim's chat screen
and confirm tap only need its API contract: pending action in, confirm tap out.

Status on 1 December 2026 (ADR-32, proposed): built and tested: notifications (all four alerts, never blocking),
photos on every report, complaints and misconduct reports with their handling, inspections and road blocks, ratings with
the average per attendant, mismatch reports, SR9 and SR11, with the staff and committee screens. Waiting for a team
decision: the "upload later" photo path (a photo store, ADR-11) and the whole assistant (the language-model provider's
record).

## Cross-slice dependencies
- Zeyad's scheduler is used by Amina's polling and Marcelino's retries. The interface is already declared in the
  repository (`src/server/modules/foundation/scheduler.ts`), so code against it now.
- Amina's ledgers and deposits feed Zeyad's money check, and are also declared as interfaces.

## Ownership changes
Several tasks cross the old area boundaries, so the team needs one ADR reassigning ownership, with the owner table in
`README.md` updated in the same pull request.
