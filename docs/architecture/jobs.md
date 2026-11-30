# The scheduler and its jobs (ADR-28)

`src/server/modules/foundation/scheduler/` runs the time-driven work. `main.ts` ticks it once a minute; on each tick every
registered job gets at most one attempt, for the latest due time at or before now. An attempt is claimed by inserting a
row keyed `<job>@<dueAt>#<attempt>` into `foundation_job_attempts` on the committed tables, so copies of the server that
tick together never run one due time twice. A failed attempt is retried on later ticks, three attempts in all, then the
due time is given up and reported in the server log; the job's cursor (`foundation_job_cursors`) moves on. After a gap,
only the latest missed due time runs.

A job that changes state runs as one audited action of the system actor through the `SystemActions` port
(`src/server/shared/system-action.ts`): one unit of work, one audit entry appended by the pipeline, events to the
outbox, commit. A run that changes nothing refuses inside the pipeline (409) and so leaves no entry and no event.

## Registered jobs (`composedJobs` in `src/server/composition/compose-server.ts`)

| Job (operation name) | Due | What one run does | Policy numbers | Task |
|---|---|---|---|---|
| `outbox.deliver` | every minute | Hands every undelivered event to every subscriber; a subscriber that throws leaves its event for the next run. No audit entry: delivery is not an action | `DELIVER_OUTBOX_EVERY_MILLISECONDS` | Z7, Z14 |
| `ticketing.closeStaleTickets` | every hour | Finds the sites with a ticket open for the maximum stay or longer, and closes those tickets through ticketing's own `closeStaleTickets` at the server's now with the normal capped fee; publishes one "ticket closed" event per ticket; the audit entry names the sites and the count | `MAXIMUM_STAY_HOURS = 24` (engineering default until the committee rules) | Z12, B14 |
| `occupancy.snapshot` | every hour, on the hour | Writes one row per site that has an open ticket: open tickets against capacity at that hour (`foundation_occupancy_snapshots`). Derived data for the dashboard, never the truth (Rule G); a measurement, so no audit entry. Read by `GET /sites/:siteId/occupancy?hours=24` | `OCCUPANCY_SNAPSHOT_EVERY_MILLISECONDS`, `DEFAULT_OCCUPANCY_HOURS = 24` | work plan: hourly occupancy |
| `licences.flagExpiring` | every day | Raises a flag, once per licence, for every valid licence that expires within the warning period, as one audited action naming the attendants; the flag keeps the attendant's site, zone and district for scoping. Read by `GET /licence-expiry-flags?siteId|zoneId|districtId` | `LICENCE_VALID_MONTHS = 12` (the licence row holds no expiry yet), `LICENCE_EXPIRY_WARNING_DAYS = 30` | work plan: licence-expiry flag |
| `payments.settlePendingPayments` | every minute | Asks the provider about every pending payment attempt and settles the ones with a final answer, as one audited action of the system actor (Amina's job, task C5, `src/server/composition/pending-payments-job.ts`) | `SETTLE_PENDING_PAYMENTS_EVERY_MILLISECONDS` | C5 |
| `ticketing.cutDriverLinks` | every day | Gives every ticket closed twelve months ago or earlier the driver reference `retired`; the ticket, fee and times stay whole. The far-away scan flags name only the ticket, so the cut covers them too. The assistant's 90-day history purge lives in the assistant service (task D19) | `TICKET_LINK_RETENTION_MONTHS = 12` | Z13 |

## Adding a job
1. Write it beside the others in `src/server/modules/foundation/jobs/` (or in the owner's area module) as a `ScheduledJob`:
   a `name`, `nextDueAfter(after)` (the next due instant strictly after `after`) and `run(dueAt)`.
2. If it changes state, run that change through `SystemActions.run` with a request id that names the due moment, so
   one due time is one audited action and a repeat is told apart in the log.
3. Register it in `composedJobs`, and add its row to the table above in the same pull request.
4. Test it through `ComposedApplication.runDueJobs()` on a `FixedClock`: tick once after composing (the calendar of a
   job begins at the first tick), move the clock, tick again.
