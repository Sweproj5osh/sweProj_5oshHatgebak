# Demo guide: Street Parking Management System (Cairo)

These demos drive the **real application code** from the terminal and print each request and the server's answer, the
way a phone app would see them. To present the app itself on a simulator, use prototype mode and its seed instead
([Present the prototype](../setup/mobile-app.md#present-the-prototype), ADR-34). Nothing under `src/` is changed or mocked by
the demos; they call the same entry point the tests and `npm start` use.

## Run it

One command, on macOS, Linux or Windows, with Node.js 24 and Docker Desktop installed (`demo/run-all.ts`):

```bash
npm ci          # once
npm run demo    # all five demos, about ten seconds
```

The command finds the database by itself: `POSTGRES_URL` in the shell, else in the repository's `.env`, else the
development PostgreSQL of `db/compose.yaml`, which it starts through Docker when it is not running. It prints every
demo, then a summary with the PASS and FAIL counts, and exits non-zero when any claim failed. Without Docker, point
`POSTGRES_URL` at any PostgreSQL 14 or later whose role may create databases (`docs/setup/database.md`).

```bash
npm run demo -- 1 5                                   # a subset, by number
npx tsx demo/01-driver-journey.ts                     # one demo on its own (needs POSTGRES_URL in the shell or .env)
NO_COLOR=1 npm run demo > out.txt                     # plain text, for slides
```

Every demo prints `PASS`/`FAIL` for each claim it makes and exits non-zero if one fails, so a broken demo is never silent.
Ready-made plain-text output of each is in `demo/output/`.

## What each demo shows

| Demo | Story | What to point out |
|---|---|---|
| **01 Driver journey** (real server wiring) | Chair is bootstrapped and signs in with code + password; committee creates district, zone, street with 3 spaces and opening hours; a driver signs in by phone and saves a car; scans the entry sign; ticket opens; street fills up; the 4th car is refused; the Chair reads the audit trail | Server stamps the time; signed site codes; one open ticket per car; roles enforced; same request id gives the same answer; refused writes leave no audit entry; the audit trail contains no plate, phone, password or code |
| **02 Fees and payment** | Five drivers leave three streets at different times: a 3h20 stay (25 EGP), a resident (0), a 14-hour stay held to the 50 EGP cap, a declined card, a "pending" provider answer, a receipt | Fee arithmetic lives only in Committee Prices; the phone never sends a time or an amount; payment cannot be taken twice; "pay later or pay cash" when the provider is unsure |
| **04 Jobs, flags and the money check** (Zeyad's slice; the test composition, clock moved by hand) | Three server copies tick at once and one due time runs once; a forgotten ticket is closed by the system after 24 hours; a thirteen-month-old ticket forgets its driver; a scan 2 km away is accepted and flagged; the hourly occupancy snapshot; the Chair's money check adds up and exports as a file; notifications down, every close still lands | The scheduler claims each due time in PostgreSQL (ADR-28); jobs are audited actions of the system actor; the flag keeps no coordinates; the money check stores nothing (Rule G); a member sees only their district |
| **05 The driver app completed** (real server wiring; ADR-29) | The committee prints an attendant's badge; a driver saves an Egyptian plate typed in Arabic; the map shows the band and the fee; the driver parks, pays and rates once; reports misconduct with a photo from the ticket; reads the two alerts the server sent; checks the badge, genuine and forged; loses the connection | One canonical plate; the map's two ports are bound; one rating per paid ticket; the report's text stays out of the audit entry; an alert is never sent twice; a badge is a signed code, read live; offline means nothing was sent |
| **03 Integrity under stress** | 20 drivers want 5 spaces; a phone retries one scan 10 times at once; a request id is reused with other content; sign-in code guessing; 2,000 random stays vs the cap; someone edits the audit log underneath the app | Exactly 5 tickets; one ticket for 10 retries; brute force is shut out; the hash chain catches an edited entry and a cut tail |

Suggested order for a short presentation: 01 (the main flow), 02 (money), 03 (why the design ranks integrity first),
then close with the project's own safety net: `npm test` (986 tests on 1 December 2026, every one against a real
PostgreSQL named by `POSTGRES_URL`) and `npm run fitness` (6 static architecture checks pass).

## What is real and what is a stand-in

- **Real:** the single entry point (token, role, request id, server clock, body checks, repeat check, one audit entry per
  successful write, outbox events), accounts and sign-in, sites and areas, ticketing, committee prices and fee
  calculation, payments, the hash-chained audit log.
- **Storage:** a real PostgreSQL named by `POSTGRES_URL` (each demo gets its own fresh database, `demo/lib.ts`).
- **Stand-ins (the project's own, by design):** sign-in codes are recorded in memory instead of being sent by SMS; the payment provider is a scripted fake (the last digit of the amount decides:
  ...1 paid, ...2 declined, ...3 pending).
- **Demo 02 uses the project's test composition** (`composeTestApplication`), because on the real server wiring the
  committee's price approval is not composed yet (see below), so no price can be applied there. Demo 02 also moves a
  clock forward so hours can pass in a second. Say this out loud if asked.

## Known gaps found while building the demos (tell your team before you present)

1. **Simultaneous separate requests: closed by ADR-23.** `demo/known-gap-parallel-requests.ts` sends 20 separate
   simultaneous opens for 5 spaces through the entry point. In memory it issued 6 tickets in 30 of 30 runs; on
   PostgreSQL without a site lock, 11 to 14. With the PostgreSQL ticket store's site lock (ADR-23) it issues exactly 5 in
   30 of 30 runs, and the test "B6 the last-space rule across separate transactions" pins it.
2. **Approvals are composed for prices and for licences** (pull requests #49 and #51): on the real server the Chair sets
   a price through `POST /approval-requests` (demos 01 and 05 do), and an approved licence change is applied in the same
   unit of work. The attendant flow (clock-in, assisted tickets, cash) is not demoed yet.
3. **The map's free-space band and first-hour fee are wired now** (the composition root binds ticketing's counts and the
   price list to the registry's two ports, ADR-29): demo 05 shows `band: "free"` and the fee once the Chair has set a price.
4. **A zero-fee ticket stays "unpaid"** (the resident in demo 02). Worth agreeing with the ticketing owner how a 0 EGP
   ticket should be shown.
