# ADR-30: Unpaid tickets block the car and the driver after 48 hours; many waivers by one member are reviewed; disputes

**Status:** Proposed · **Date:** 2026-12-01 · **Proposed by:** Karim (Teammate B), for the team to accept (ADR-24)

## Context
Street parking has no barrier. A car can park without scanning, or drive off after the exit scan without paying, and
the ticket then stays unpaid. The attendant already handles the car on the spot: an assisted ticket when the driver did
not scan, and a cash tick (`tickCash`) when the attendant takes the money, which marks the ticket paid and names the
attendant. Nothing happens, though, to a driver who leaves without paying and never pays later.

Waivers (task C15) let a member forgive an unpaid or disputed ticket directly, with a mandatory reason, without the
Chair's approval. Nothing watches a member who waives often.

## Decision
1. **Block after 48 hours unpaid.** A closed ticket still unpaid 48 hours after its close blocks both the car (its plate
   reference) and the driver's account. The block is automatic and computed from the tickets (Rule G: the tickets are
   the truth), never stored by hand.
   - A blocked driver's app is refused when it opens a ticket, with the amount owed.
   - When an attendant opens an assisted ticket for a blocked car, the staff app is told the car owes money, so the
     attendant collects it on the spot.
   - The block lifts by itself once every such ticket is paid or waived.
2. **The Chair sets the 48 hours.** 48 hours is the base case. The Chair changes it through an approval request, as
   for prices; the system stores the committee's number and decides nothing itself.
3. **No photo** when the attendant opens a ticket by hand. The typed plate and the audit entry already show who opened
   it and when; a photo of a car is personal data (Law 151 of 2020) and needs a storage provider not chosen yet.
4. **Many waivers are reviewed.** A member who waives more than 7 tickets in one Cairo calendar month is flagged for the
   Chair, with the waivers and their reasons. The flag asks for a review; it does not stop the member.

5. **Disputes** (team work plan step 6). A driver disputes their own closed, unpaid ticket once, with a reason; the
   ticket is disputed and the driver is not blocked while it waits. A member of the ticket's district (or the Chair)
   decides, with a reason: **waive** (waived; a waiver record that counts in that member's monthly review of decision 4)
   or **uphold** (unpaid again: the one new payment path, disputed → unpaid; the 48 hours of decision 1 start from the
   decision). A ticket is never disputed twice. No deadline for the decision for now.

## Alternatives rejected
- Paying before the exit scan closes the ticket: a failed payment would leave the ticket open and the fee rising, which
  charges the driver for the system's own failure.
- Blocking only the plate, or only the account: a driver can register another car or another account.
- Every waiver approved by the Chair: too slow for small, frequent cases; the monthly review keeps members accountable.
- A photo on every assisted ticket: privacy and storage cost for little extra proof.

## Consequences
- Easier: unpaid parking has a consequence; the committee sees members who waive a lot.
- Harder: opening a ticket asks one more question (is this car or driver blocked?); the attendant's screen shows the
  owed amount; a new approvable setting (the hours) joins prices.
- Built in the same pull request as this record, at the owner's request (Karim), so the team reviews the decision and
  its code together; if the team rejects the record, the code goes with it:
  - decisions 1 and 2, the block: `ticketing/unpaid-block.ts` (`createUnpaidBlock`, `DEFAULT_UNPAID_BLOCK_HOURS` = 48).
    A driver's open is refused with "unpaid parking to pay first"; the assisted ticket answers `owedByCar`, which the
    attendant's screen shows. A ticket with no fee (a resident's, an open team question) never blocks, so residents
    are not blocked by their own free tickets. The hours are an approval kind, `unpaid block hours`, system-wide, so
    only the Chair files it and it applies at once; ticketing keeps the number in its own settings table, so a scan
    never asks the approvals module (Rule D);
  - decision 5, disputes (`money-and-governance/disputes`, migration 0010; the disputed → unpaid path keeps the
    decision's moment as the ticket's `unpaidSince`);
  - decision 4, the waiver review (`GET /committee/waiver-reviews`, each waiver kept in the `waivers` schema,
    migration 0009).

## Related
ADR-01 (qualities: integrity, accountability), ADR-12 (no photo on deposits), ADR-24 (the team decides),
`docs/rules/ARCHITECTURE_RULES.md` §3 (the system never sets a price or decides a licence), task C15 (waivers).
