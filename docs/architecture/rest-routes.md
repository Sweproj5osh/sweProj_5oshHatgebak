# REST route catalogue

Every endpoint the server answers, in registration order (ADR-22). Paths are relative to the server's HTTPS address;
`:name` is a path parameter. Controllers live in `src/server/modules/` (a `…/` repeats the folder of the row above).
Client constants live in `src/apps/shared-client/*/*-routes.ts`. **Status codes are exactly the ones each operation
answered before the restructure**; only the URLs changed (the left column shows each old one).

How a path parameter reaches the operation: the value joins the query of a read and the body of every other kind,
before the server-clock rule, the schema, the body hash and the audit entry see the input. The body or query may repeat
the field with the same value (the shared client and the tests do); another value is refused with 400 ("the request
repeats a field the path names, with another value"). A known path with the wrong method answers 404 after the token
check, as an unknown path does.

| Operation (kind) | Endpoint | Before | Controller | Client constant |
|---|---|---|---|---|
| requestSignInCode (public) | `POST /sign-in-codes` | `POST /sign-in/code` | `identity-and-registry/accounts-and-access-control/sign-in-controller.ts` | DRIVER_REQUEST_CODE_PATH |
| signIn (public) | `POST /sessions` | `POST /sign-in` | `identity-and-registry/accounts-and-access-control/sign-in-controller.ts` | DRIVER_SIGN_IN_PATH |
| signIn (public) | `POST /committee-sessions` | `POST /sign-in/committee` | `identity-and-registry/accounts-and-access-control/sign-in-controller.ts` | — |
| personalData.createPerson (write) | `POST /people` | unchanged | `identity-and-registry/accounts-and-access-control/people-controller.ts` | — |
| personalData.addCar (write) | `POST /cars` | unchanged | `identity-and-registry/accounts-and-access-control/cars-controller.ts` | DRIVER_CARS_PATH |
| signIn.setCommitteePassword (write) | `PUT /people/:personId/committee-password` | `POST /committee/password` | `…/people-controller.ts` | — |
| personalData.erase (write) | `POST /erasures` | `POST /people/erasure` | `…/people-controller.ts` | — |
| personalData.findOrCreateWalkInCar (write; attendant, for an assisted ticket: the plate in, the car and walk-in driver references out; ADR-27) | `POST /walk-in-cars` | new | `…/cars-controller.ts` | STAFF_WALK_IN_CARS_PATH |
| personalData.ownCars (read, own) | `GET /cars` | unchanged | `…/cars-controller.ts` | DRIVER_CARS_PATH |
| personalData.lookUpPlate (read, staff-scoped, logged) | `GET /cars/:carRef/plate` | `GET /plates/look-up` | `…/cars-controller.ts` | — |
| audit.readByScope (read, own) | `GET /audit-log` | unchanged | `foundation/audit-log/audit-log-controller.ts` | — |
| audit.verifyChain (read, own) | `GET /audit-log/verification` | unchanged | `…/audit-log-controller.ts` | — |
| exports.auditLog (read, own; answers `text/csv`) | `GET /audit-log/export.csv` | new | `foundation/exports/index.ts` | — |
| exports.occupancy (read, staff-scoped; answers `text/csv`) | `GET /sites/:siteId/occupancy/export.csv` | new | `foundation/exports/index.ts` | — |
| exports.moneyCheck (read, staff-scoped; answers `text/csv`; query `month=YYYY-MM`, `districtId`) | `GET /money-check/export.csv` | new | `foundation/exports/index.ts` | — |
| moneyCheck.dashboard (read, staff-scoped; member or Chair; query `month=YYYY-MM` default the current Cairo month, `districtId` a member's own or any for the Chair) | `GET /money-check` | new | `money-and-governance/money-check-dashboard/money-check-controller.ts` | — |
| moneyCheck.site (read, staff-scoped; member or Chair; the site's figures with its closed tickets and deposits) | `GET /sites/:siteId/money-check` | new | `…/money-check-controller.ts` | — |
| assignments.assignAttendant (write) | `POST /attendant-assignments` | `POST /assignments/attendants` | `identity-and-registry/licensing-assignment-attendance/assignments-controller.ts` | — |
| assignments.changeShift (write) | `PATCH /attendant-assignments/:attendantId` | `POST /assignments/attendants/shift` | `…/assignments-controller.ts` | — |
| assignments.releaseAttendant (write) | `POST /attendant-releases` | `POST /assignments/attendants/release` | `…/assignments-controller.ts` | — |
| assignments.assignInspector (write) | `PUT /inspector-assignments/:inspectorId` | `POST /assignments/inspectors` | `…/assignments-controller.ts` | — |
| licences.issue (write) | `POST /licences` | unchanged | `identity-and-registry/licensing-assignment-attendance/licences-controller.ts` | — |
| licences.status (read, staff-scoped) | `GET /attendants/:attendantId/licence` | `GET /licences/status` | `…/licences-controller.ts` | — |
| licences.badge (read, open; any signed-in role; query `code`, the text of the badge's QR code; a forged code answers 400) | `GET /attendant-badges` | new | `…/badges-controller.ts` | DRIVER_BADGE_PATH |
| licences.badgeCode (read, staff-scoped; member or Chair; the text to print on the attendant's badge) | `GET /attendants/:attendantId/badge-code` | new | `…/badges-controller.ts` | — |
| evidence.attachPhoto (write; driver, attendant, inspector; body `content` base64, `contentType` image/jpeg or image/png, at most 2 MB; 415, 400, 413 refusals) | `POST /photos` | new | `messages-and-complaints/operations.ts` | DRIVER_PHOTOS_PATH |
| complaints.reportMisconduct (write; driver; body `ticketId`, `text`, optional `photoId`; another driver's ticket is "unknown ticket" 404) | `POST /misconduct-reports` | new | `messages-and-complaints/operations.ts` | DRIVER_MISCONDUCT_REPORTS_PATH |
| scores.rateTicket (write; driver; body `stars` 1 to 5; one rating per paid ticket: 409 "already rated" or "ticket not paid") | `PUT /tickets/:ticketId/rating` | new | `messages-and-complaints/operations.ts` | DRIVER_RATING_PATH |
| notifications.mine (read, own; any role; one's own messages newest first) | `GET /notifications` | new | `messages-and-complaints/operations.ts` | DRIVER_NOTIFICATIONS_PATH |
| complaints.file (write; inspector, member, Chair, attendant; body `aboutPersonId`, `text`, optional `photoId`; about staff strictly below the filer, inside the filer's scope; 400 "text required" or "only about staff", 404 "unknown person" or "unknown photo", 403 "cannot complain upward" or "not allowed here"; text kept out of the audit entry) | `POST /complaints` | new (ADR-32) | `messages-and-complaints/staff-operations.ts` | STAFF_COMPLAINTS_PATH |
| complaints.inbox (read, own; inspector, member, Chair; query `view` open (default) or decided; the reader's own, assigned and in-scope cases, staff complaints and drivers' reports, oldest first) | `GET /complaints` | new (ADR-32) | `…/staff-operations.ts` | COMMITTEE_COMPLAINTS_PATH |
| complaints.assign (write; member, Chair; body `assigneeId`: an inspector or member with scope over the case, neither filer nor subject; 409 "cannot assign this person") | `POST /complaints/:complaintId/assignment` | new (ADR-32) | `…/staff-operations.ts` | COMMITTEE_COMPLAINT_ASSIGNMENT_PATH |
| complaints.escalate (write; member of the case's district; body `reason`; the case goes to the Chair) | `POST /complaints/:complaintId/escalation` | new (ADR-32) | `…/staff-operations.ts` | COMMITTEE_COMPLAINT_ESCALATION_PATH |
| complaints.decide (write; the handling level: member of the district, or the Chair; body `decision` upheld or dismissed, `reason`; once: 409 "already decided"; nobody decides a case about themselves) | `POST /complaints/:complaintId/decision` | new (ADR-32) | `…/staff-operations.ts` | COMMITTEE_COMPLAINT_DECISION_PATH |
| inspections.fileReport (write; inspector, member, Chair; body `siteId`, `text`, optional `photoId`; inside the filer's scope) | `POST /inspection-reports` | new (ADR-32) | `…/staff-operations.ts` | STAFF_INSPECTION_REPORTS_PATH |
| inspections.reports (read, staff-scoped; query `siteId`, `zoneId` or `districtId`; newest first) | `GET /inspection-reports` | new (ADR-32) | `…/staff-operations.ts` | COMMITTEE_INSPECTION_REPORTS_PATH |
| roadBlocks.report (write; attendant at the own site, inspector in the zone; body `siteId`, `text`, optional `photoId`; 409 "site already blocked") | `POST /road-block-reports` | new (ADR-32) | `…/staff-operations.ts` | STAFF_ROAD_BLOCK_REPORTS_PATH |
| roadBlocks.reports (read, staff-scoped; query `siteId`, `zoneId` or `districtId`, optional `state` reported, confirmed, rejected or cleared) | `GET /road-block-reports` | new (ADR-32) | `…/staff-operations.ts` | STAFF_ROAD_BLOCK_REPORTS_PATH |
| roadBlocks.confirm (write; inspector, member, Chair with scope over the site, never the reporter; the site takes no new ticket until cleared; 409 "already decided", "cannot decide your own report" or "site already blocked") | `POST /road-block-reports/:reportId/confirmation` | new (ADR-32) | `…/staff-operations.ts` | STAFF_ROAD_BLOCK_CONFIRMATION_PATH |
| roadBlocks.reject (write; as confirm; body `reason`) | `POST /road-block-reports/:reportId/rejection` | new (ADR-32) | `…/staff-operations.ts` | STAFF_ROAD_BLOCK_REJECTION_PATH |
| roadBlocks.clear (write; inspector, member, Chair with scope over the site; body `reason`; 409 "not a confirmed block") | `POST /road-block-reports/:reportId/clearance` | new (ADR-32) | `…/staff-operations.ts` | STAFF_ROAD_BLOCK_CLEARANCE_PATH |
| mismatches.report (write; inspector, member, Chair; body `siteId`, `kind` "car without ticket" (with `plate`) or "ticket without car" (with `ticketId`), optional `text`, `photoId`; the plate is replaced by `carRef` in the audit entry; 409 "the car has an open ticket here" or "not an open ticket at this site") | `POST /mismatch-reports` | new (ADR-32) | `…/staff-operations.ts` | STAFF_MISMATCH_REPORTS_PATH |
| mismatches.reports (read, staff-scoped; query `siteId`, `zoneId` or `districtId`; newest first) | `GET /mismatch-reports` | new (ADR-32) | `…/staff-operations.ts` | COMMITTEE_MISMATCH_REPORTS_PATH |
| scores.attendantRating (read, own; the attendant themself, or staff with scope over the attendant's site; the mean stars over the attendant's shifts, `average` null without ratings; 404 "unknown attendant") | `GET /attendants/:attendantId/rating` | new (ADR-32) | `…/staff-operations.ts` | COMMITTEE_ATTENDANT_RATING_PATH |
| attendance.clockIn (write) | `POST /attendances` | `POST /attendance/clock-in` | `identity-and-registry/licensing-assignment-attendance/attendance-controller.ts` | ATTENDANT_CLOCK_IN_PATH |
| attendance.clockOut (write) | `PATCH /attendances/current` | `POST /attendance/clock-out` | `…/attendance-controller.ts` | — |
| attendance.recordLocation (telemetry) | `POST /location-readings` | `POST /attendance/location-readings` | `…/attendance-controller.ts` | — |
| attendance.offSiteFlags (read, staff-scoped) | `GET /off-site-flags` | `GET /attendance/off-site-flags` | `…/attendance-controller.ts` | — |
| assignments.appointMember (write) | `PUT /member-appointments/:memberId` | `POST /assignments/members` | `…/assignments-controller.ts` | — |
| signals.occupancy (read, staff-scoped) | `GET /sites/:siteId/occupancy` | new | `foundation/signals/occupancy.ts` | — |
| signals.licenceExpiryFlags (read, staff-scoped) | `GET /licence-expiry-flags` | new | `foundation/signals/licence-expiry.ts` | — |
| signals.farAwayScanFlags (read, staff-scoped) | `GET /far-away-scan-flags` | new | `foundation/signals/far-away-scans.ts` | — |
| signals.refusedScans (read, staff-scoped; inspector, member, Chair; query `siteId`, `zoneId` or `districtId`, optional `day` YYYY-MM-DD (Cairo, today by default); the refused driver scans per site, most first, SR9) | `GET /refused-scans` | new (ADR-32) | `foundation/signals/refused-scans.ts` | COMMITTEE_REFUSED_SCANS_PATH |
| signals.siteRanking (read, staff-scoped; member, Chair; query `districtId` or `zoneId` (none: every site, the Chair), optional `month` YYYY-MM; the sites by tickets closed in the Cairo month, SR11) | `GET /site-ranking` | new (ADR-32) | `foundation/signals/site-ranking.ts` | COMMITTEE_SITE_RANKING_PATH |
| sites.createDistrict (write) | `POST /districts` | unchanged | `identity-and-registry/sites-and-areas/districts-controller.ts` | — |
| sites.relabelDistrict (write) | `PATCH /districts/:districtId` | `POST /districts/label` | `…/districts-controller.ts` | — |
| sites.createZone (write) | `POST /zones` | unchanged | `identity-and-registry/sites-and-areas/zones-controller.ts` | — |
| sites.relabelZone (write) | `PATCH /zones/:zoneId` | `POST /zones/label` | `…/zones-controller.ts` | — |
| sites.createSite (write) | `POST /sites` | unchanged | `identity-and-registry/sites-and-areas/sites-controller.ts` | — |
| sites.replaceOutline (write) | `PUT /sites/:siteId/outline` | `POST /sites/outline` | `…/sites-controller.ts` | — |
| sites.changeCapacity (write) | `POST /sites/:siteId/capacity-changes` | `POST /sites/capacity` | `…/sites-controller.ts` | — |
| sites.setWeeklyHours (write) | `PUT /sites/:siteId/opening-hours` | `POST /sites/hours` | `…/sites-controller.ts` | COMMITTEE_OPENING_HOURS_PATH |
| sites.declareSpecialEvent (write) | `POST /sites/:siteId/special-events` | `POST /sites/special-events` | `…/sites-controller.ts` | — |
| sites.details (read, open) | `GET /sites/:siteId` | `GET /sites/details` | `…/sites-controller.ts` | — |
| sites.statusNow (read, open) | `GET /sites/:siteId/status` | `GET /sites/status` | `…/sites-controller.ts` | — |
| sites.nearby (read, open) | `GET /sites` | `GET /sites/nearby` | `…/sites-controller.ts` | DRIVER_MAP_NEARBY_PATH |
| sites.capacityHistory (read, staff-scoped) | `GET /sites/:siteId/capacity-changes` | `GET /sites/capacity-history` | `…/sites-controller.ts` | — |
| ticketing.openTicket (write; optional `latitude`, `longitude` of the scan, measured against the site and dropped from the audit entry, task B15; 409 "unpaid parking to pay first" for a driver or car past the unpaid-ticket block time, ADR-30) | `POST /tickets` | `POST /tickets/open` | `parking-and-prices/ticketing/tickets-controller.ts` | DRIVER_OPEN_TICKET_PATH |
| ticketing.closeTicket (write) | `POST /tickets/:ticketId/closure` | `POST /tickets/close` | `…/tickets-controller.ts` | DRIVER_CLOSE_TICKET_PATH |
| ticketing.openAssistedTicket (write; the answer adds `owedByCar`, what the car owes past the unpaid-ticket block time, ADR-30) | `POST /assisted-tickets` | `POST /tickets/open-assisted` | `parking-and-prices/ticketing/assisted-tickets-controller.ts` | — |
| ticketing.closeAssistedTicket (write) | `POST /assisted-tickets/:ticketId/closure` | `POST /tickets/close-assisted` | `…/assisted-tickets-controller.ts` | — |
| ticketing.ticketHistory (read, own) | `GET /tickets` | unchanged | `…/tickets-controller.ts` | — |
| ticketing.ticketStatus (read, own) | `GET /tickets/:ticketId` | `GET /tickets/status` | `…/tickets-controller.ts` | — |
| ticketing.receipt (read, own, logged) | `GET /tickets/:ticketId/receipt` | `GET /tickets/receipt` | `…/tickets-controller.ts` | DRIVER_RECEIPT_PATH |
| ticketing.freeSpaces (read, open) | `GET /sites/:siteId/free-spaces` | `GET /tickets/free-spaces` | `…/tickets-controller.ts` | — |
| example.driver.openTicket (write) | `POST /example/tickets` | unchanged | `server/composition/foundation-operations.ts` | — |
| example.attendant.tickCash (write) | `POST /example/cash-ticks` | unchanged | `server/composition/foundation-operations.ts` | — |
| example.inspector.confirmDeposit (write) | `POST /example/deposit-confirmations` | unchanged | `server/composition/foundation-operations.ts` | — |
| example.member.fileRequest (write) | `POST /example/requests` | unchanged | `server/composition/foundation-operations.ts` | — |
| example.chair.approveRequest (write) | `POST /example/approvals` | unchanged | `server/composition/foundation-operations.ts` | — |
| payments.payInApp (write) | `POST /payments` | `POST /payments/app` | `money-and-governance/payments/payments-controller.ts` | DRIVER_PAY_PATH |
| payments.addCorrection (write; member or Chair, reason mandatory) | `POST /payments/:paymentId/corrections` | new | `…/payments-controller.ts` | — |
| payments.tickCash (write; the attendant whose session is bound to the ticket's site) | `POST /cash-ticks` | new | `money-and-governance/payments/cash-controller.ts` | — |
| payments.cashDue (read, own; the attendant's own site, query `shiftDay` as `YYYY-MM-DD`, default today in Cairo) | `GET /cash-due` | new | `…/cash-controller.ts` | — |
| payments.cashList (read, own, logged; the attendant's own site: cars parked now and cars waiting to pay cash, with plates) | `GET /sites/:siteId/cash-list` | new | `…/cash-controller.ts` | — |

| cashCustody.recordDeposit (write; the attendant's bound site, the shift is today in Cairo, body carries the amount only) | `POST /deposits` | new | `money-and-governance/cash-custody/deposits-controller.ts` | — |
| cashCustody.ownDeposits (read, own) | `GET /own-deposits` | new | `…/deposits-controller.ts` | — |
| cashCustody.siteDeposits (read, staff-scoped; query `siteId` required) | `GET /deposits` | new | `…/deposits-controller.ts` | — |
| cashCustody.confirmDeposit (write; the inspector of the site's zone, ADR-12) | `POST /deposits/:depositId/confirmation` | `POST /example/deposit-confirmations` (the foundation's example) | `…/deposits-controller.ts` | — |
| cashCustody.rejectDeposit (write; the same inspector, reason mandatory) | `POST /deposits/:depositId/rejection` | new | `…/deposits-controller.ts` | — |
| approvals.fileRequest (write; a member for a site in their district, reason mandatory; body `kind` (price change, licence suspension, licence revocation, licence reinstatement or unpaid block hours) with `siteId` and the three prices, or `licenceId` (for a reinstatement, the revoked licence), or `hours` (the Chair only, system-wide, ADR-30); the Chair's request is approved at once) | `POST /approval-requests` | new | `money-and-governance/approvals/approvals-controller.ts` | — |
| approvals.requests (read, own; query `state` required: pending, approved or rejected; the Chair sees all, a member their own) | `GET /approval-requests` | new | `…/approvals-controller.ts` | — |
| approvals.approve (write; the Chair, never on their own request) | `POST /approval-requests/:approvalRequestId/approval` | new | `…/approvals-controller.ts` | — |
| approvals.reject (write; the Chair, reason mandatory) | `POST /approval-requests/:approvalRequestId/rejection` | new | `…/approvals-controller.ts` | — |
| waivers.waiveTicket (write; a member of the ticket's district or the Chair, reason mandatory; unpaid or disputed → waived) | `POST /tickets/:ticketId/waiver` | new | `money-and-governance/waivers/waivers-controller.ts` | — |
| waivers.reviews (read, own; the Chair; query `month=YYYY-MM`, default the current Cairo month; members with more than 7 waivers, ADR-30) | `GET /committee/waiver-reviews` | new | `…/waivers/waiver-reviews.ts` | — |
| disputes.dispute (write; the ticket's driver, a closed unpaid ticket, once, reason mandatory; → disputed) | `POST /tickets/:ticketId/dispute` | new | `money-and-governance/disputes/disputes-controller.ts` | — |
| disputes.decide (write; a member of the ticket's district or the Chair; body `decision` waive or uphold, reason mandatory; → waived, or unpaid again) | `POST /tickets/:ticketId/dispute-decision` | new | `…/disputes-controller.ts` | — |
| disputes.ofTicket (read, own; the ticket's driver, or a member or the Chair with scope over the site) | `GET /tickets/:ticketId/dispute` | new | `…/disputes-controller.ts` | — |
| disputes.list (read, own; member or Chair; query `state` open, waived or upheld, default open; a member's own district only) | `GET /committee/disputes` | new | `…/disputes-controller.ts` | — |
| committeeLists.sites (read, own; member or Chair; zones with their sites, a member's own district only) | `GET /committee/sites` | new | `money-and-governance/committee-lists/committee-lists-controller.ts` | — |
| committeeLists.attendants (read, own, logged; member or Chair; licensed attendants with name, site and licence state, a member's own district only) | `GET /committee/attendants` | new | `…/committee-lists-controller.ts` | — |

| prices.history (read, open; every version of a site, earliest first, and the one in force now) | `GET /sites/:siteId/prices` | new | `money-and-governance/price-history/index.ts` | — |
| prices.current (read, open; 404 "no price known" without one) | `GET /sites/:siteId/prices/current` | new | `…/price-history/index.ts` | — |
| ticketing.frequentSites (read, own; the driver's sites, most visited first, task B16) | `GET /frequent-sites` | new | `parking-and-prices/ticketing/tickets-controller.ts` | — |

Registration order: cash custody's five operations follow the audit log's and precede licensing's; the nineteen of
messages-and-complaints (the driver's four, then the staff side's fifteen) follow licensing's and precede the money check's; payments' five follow those and precede the
price-history reads, which precede sites' (`composeRegistry`, alphabetical by module). The
reconciliation of pending payments (`payments.settlePendingPayments`) is not a route: it is a scheduled job run as the system actor
(`src/server/composition/pending-payments-job.ts`).
