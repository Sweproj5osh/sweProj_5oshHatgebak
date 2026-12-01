# ADR-32: The staff side of Messages & Complaints: complaints up the hierarchy, road blocks that close a site, mismatch reports, the refused-scan counter and the chosen-site rank

**Status:** Proposed · **Date:** 2026-12-01 · **Proposed by:** Marcelino (Lino, Teammate A), for the team to accept (ADR-24)

## Context
The team work plan (`docs/team/WORK_PLAN.md`) gives Marcelino the staff side of Messages & Complaints: complaints and
misconduct reports, inspections and road blocks, ratings, mismatch reports, the SR9 refused-scan counter and the SR11
chosen-site rank, and the notifications that never block. The driver-facing part was built in ADR-29. The interfaces
declared in `complaints-inspections-ratings.ts` were placeholders, and the software requirements specification (SRS)
that defines mismatch reports, SR9 and SR11 is not in the repository, so the owner asked for the gaps to be filled and
the choices recorded here for the team to check. The number ADR-31 is taken by the hosting proposal on its own branch.

## Decision
1. **Complaints go up the hierarchy** (task D13). A staff member complains about someone strictly below them
   (Chair > Member > Inspector > Attendant), inside their own scope: the subject's post (an attendant's site, an
   inspector's zone, a member's district) must be a place the filer may act on. An attendant, with nobody below, is
   answered "cannot complain upward"; a complaint about a driver, "only about staff". The complaint goes to the level
   directly above the filer: an inspector's to the member of the subject's district, a member's or the Chair's to the
   Chair. A driver's misconduct report (ADR-29) is the same kind of case, handled by the member of its district. The
   handler assigns the case to an inspector or a member with scope over it (never the filer or the subject), a member
   passes it to the Chair with a reason, and the handler decides it once, upheld or dismissed, with a reason. Nobody
   handles a case about themselves, and the inbox never shows a member a case about themselves. The text stays out of
   the audit entry, as the driver's report's does; the decision's entry names the subject, so they can read the outcome.
2. **A confirmed road block closes the site to new tickets** (task D14). An attendant at their own site, or an
   inspector of the zone, reports it; another inspector of the zone, a member of the district or the Chair confirms or
   rejects it, never the reporter. The confirmation places the block in Sites & Areas in the same unit of work
   (`markRoadBlocked`), so `statusAt` answers closed ("closed: road blocked") and ticketing's own question "is the site
   open?" refuses a new ticket. Ticketing never asks Messages & Complaints (Rule D). Closing a ticket does not ask
   whether the site is open, so a parked car still leaves; a declared free period stays free. One block per site at a
   time; it is cleared, with a reason, by staff with scope over the site.
3. **Mismatch reports compare the street with the server's open tickets.** An inspector reports either a car parked
   with no open ticket at the site (by its plate) or an open ticket whose car is gone (by the ticket). The server
   decides from its own tickets: a car with an open ticket there, or a ticket that is not open at the site, is no
   mismatch and nothing is kept. The plate becomes a car reference in the personal-data store, as at an assisted
   ticket (a plate nobody registered becomes a walk-in car), and the audit entry carries the reference, never the
   plate (Rule F, F12). No count comes from the phone (Rule I): the inspector names what they see, one car at a time.
4. **SR9, the refused-scan counter.** Every driver entry or exit scan the server refuses is counted per site and Cairo
   day, with the refusal ("forged code", "site full", …). The refusal rolls its unit of work back, so the count is
   written beside it, as sign-in counts wrong codes; a scan naming a site nobody registered is not counted, no driver is
   named, and a failure to count is logged and never changes the driver's answer. Many "forged code" refusals at one
   site point at a fake sign; many "site full" at demand. Staff of the place read it per day.
5. **SR11, the chosen-site rank.** The sites of a district (or every site, for the Chair) ranked by the tickets closed
   there in a Cairo month, with visits per space; equal visits share a rank. Derived on every read, never stored
   (Rule G), for the committee's price and capacity decisions.
6. **The two remaining alerts** (task D10). Every live Chair hears of a request waiting for their decision; the
   attendant hears that the inspector confirmed their deposit. Each message is kept under the event's id (and the
   Chair's) before it is sent, so a repeat sends nothing twice and a failed delivery is retried by the outbox (ADR-07).
7. **The rating per attendant** (task D15) is the mean of the stars given for tickets that closed at a site while the
   attendant was clocked in there; ratings stay against the ticket and the site, never the driver (ADR-29).

## Alternatives rejected
- A complaint routed to a named person: the member of a district can change; the level and the place are what last.
- A road block kept only in Messages & Complaints: ticketing would have to ask a may-fail module before every ticket
  (Rule D). A block that also refuses a car leaving: the driver would pay for the road.
- A head count typed by the inspector: a count from a phone (Rule I) that the server cannot check.
- Counting refused scans in the request pipeline for every operation: a change to the team's foundation for one signal.
- Ranking by tickets opened: open tickets of a month still change; closed ones do not.

## Consequences
- Easier: the staff screens Amina built answer for real; the committee has one inbox for staff complaints and
  drivers' reports; a blocked road stops new tickets at once and is traceable to who confirmed and who cleared it.
- Harder: opening a ticket reads one more record (the site's block); the refused-scan table grows with every refusal.
- Not done, and why: the photo upload that waits while a photo store is down (task D12) needs a photo store, which is a
  provider not chosen (ADR-11); photos stay in the database. The AI Assistant (tasks D17 to D20) waits for the team's
  decision record on the language-model provider (work plan), as the owner decided.
- If the team rejects a decision here, its code goes with it: complaints in `messages-and-complaints/complaints.ts`,
  road blocks in `inspections.ts` and Sites & Areas' `markRoadBlocked`, mismatches in `mismatch-reports.ts`, SR9 and
  SR11 in `foundation/signals/refused-scans.ts` and `site-ranking.ts`.

## Related
ADR-01 (integrity, accountability), ADR-07 (outbox), ADR-11 (providers behind ports), ADR-13 (unit of work), ADR-14
(redaction), ADR-24 (the team decides), ADR-27 (ownership follows the work plan), ADR-29 (the driver-facing part),
ADR-30 (disputes, which superseded `Scores.dispute`).
