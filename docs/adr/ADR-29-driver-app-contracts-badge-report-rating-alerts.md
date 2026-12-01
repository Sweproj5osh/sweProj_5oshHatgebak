# ADR-29: The driver app's missing contracts: a signed badge code, and the driver-facing part of Messages & Complaints

**Status:** Accepted · **Date:** 2026-12-01 · **Decided by:** the team (recorded by Zeyad Khaled; ADR-24, ADR-27)

## Context
Mahinour's slice of the work plan left three driver items unbuilt because the server had no contract for them: the
attendant badge scan (FR2.7), the misconduct report with a photo and the rating (FR2.11, FR2.16, SR21), and the
notifications (task D10). Messages & Complaints held interfaces only. The same slice asked for Egyptian plates, which the
plate rule refused, and for the map's free-space band and fee, whose two ports the composition root never filled.

## Decision
- **A badge is a signed code**, like a site's entry code: `SAYESB1.<base64url attendant id>.<HMAC>` under the site-code
  secret (`BadgeCodeSigner`). The badge names the attendant only; what the driver sees (licence state, site, zone, name)
  is read live at the scan by `licences.badge`, open to any signed-in person as the printed badge is to anyone on the
  street. A forged code answers 400 and reveals nothing. The committee prints the text from `licences.badgeCode`.
  `PersonalData.badgeNameOf` serves a staff member's name and never a driver's.
- **The driver-facing part of Messages & Complaints is built, additively**, in the module Marcelino owns: a misconduct
  report filed from the ticket, routed to the site's district; one rating per paid ticket, kept against the ticket and
  the site, never the driver; photo evidence capped at two megabytes, held in the records table until a photo store is
  chosen (ADR-11); and a notifier that keeps each message under its event id before sending, so an at-least-once
  delivery never sends twice and a failed delivery is retried by the outbox (ADR-07). The staff side (assign, decide,
  escalate, inspections, road blocks, disputes) stays Marcelino's, against the interfaces as he declared them.
  Migration 0006 adds the records tables of the three schemas 0001 created.
- **Egyptian plates are accepted**: one canonical text per plate, Eastern Arabic digits made Western and every alef bare,
  Latin and Arabic letters never mixed. The app offers a plate keypad.
- **The map's two ports are bound** by the composition root to ticketing's counts and the price list once both exist.

## Alternatives rejected
- A badge that carries the licence state: it would be true at printing and wrong after a suspension.
- A per-driver notification table keyed by person: a repeat of the same event would send twice; the event id is the key.
- Waiting for the staff side before any driver item: the driver app would ship without its SRS "must" items.

## Consequences
- The driver journey runs end to end on the server's own composition (`driver-journey.test.ts`), except that the price
  still needs an approving price list until the approvals desk is composed (`docs/demo/DEMO.md`, known gap 2).
- Marcelino builds the staff side on the desks' stores: `MisconductReportDesk.reportsOfDistrict`, `RatingDesk.averageOfSite`.
