# ADR-28: The scheduler claims each due time once, in PostgreSQL, and retries a failed one three times

**Status:** Accepted · **Date:** 2026-11-30 · **Decided by:** the team (recorded by Zeyad Khaled; ADR-24)

## Context
Task Z11 asks for a scheduler that runs due jobs once, retries failed jobs and never runs a job twice for one due time.
The server runs as stateless copies behind a load balancer (ADR-03), so two copies tick at the same moment and an
in-memory guard would let both run the same job. The pending-payments job (task C5) and the retries of notifications
(task D11) already code against the `ScheduledJob` interface, and until now `main.ts` ran jobs on a plain timer.

## Decision
- The scheduler lives in `src/server/modules/foundation/scheduler/`. A job declares its own calendar
  (`nextDueAfter(after)`) and its `run(dueAt)`.
- Every attempt to run a job for a due time is one row in `foundation.records` (`foundation_job_attempts`, key
  `<job>@<dueAt>#<attempt>`). The row is inserted on the committed tables before the job runs; a key already held means
  another copy claimed that attempt, so the copy does nothing. One due time therefore runs once across every copy.
- A cursor row per job (`foundation_job_cursors`) remembers the last due time finished and a retry still owed. A failed
  attempt is retried on later ticks up to three times (`MAXIMUM_ATTEMPTS_PER_DUE_TIME`); then the due time is given up,
  reported to the server log, and the job moves on.
- After a gap, only the latest missed due time runs: the scheduler does not replay every minute the server slept through.
- `main.ts` ticks the scheduler every minute; the outbox delivery (task Z7) is the first registered job. A job that
  changes state runs as one audited action of the system actor through the `SystemActions` port
  (`src/server/shared/system-action.ts`), answered by the entry point.
- Job attempts and cursors are bookkeeping, not business data: they carry no audit entry.

## Alternatives rejected
- In-process bookkeeping: two copies would both run a due time; breaks the Z11 promise of zero duplicates.
- A `SELECT … FOR UPDATE` lease: needs a new table and SQL in the module; the unique key does the same with
  `TableAccess` alone.
- Replaying every missed due time after a gap: a stale-ticket sweep run 1,440 times for one lost day changes nothing a
  single run would not; the latest due time is the one that matters.

## Consequences
- Easier: one place to register a job; the same run-once rule for every job; a retry needs no code in the job.
- Harder: a job must be safe to run again after a crash mid-run (its own writes commit or roll back in one audited
  action, so a crash leaves nothing and the retry starts clean).

## Related
ADR-03, ADR-07, ADR-13, ADR-21. Supersedes the plain timer that `main.ts` ran jobs on.
