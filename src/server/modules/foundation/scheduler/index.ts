/**
 * Scheduler — owner: the team (Area 1, task Z11). May-fail set.
 * Runs time-driven jobs once per due time, with retries, across every server copy (ADR-28): stale tickets, retention,
 * pending payments, outbox delivery, the occupancy and licence-expiry snapshots. Provides no interface to other
 * modules; job owners register their jobs with it in the composition root.
 */
import type { TableAccess } from '../../../shared/unit-of-work';
import { JobScheduler } from './scheduler-service';

export { MAXIMUM_ATTEMPTS_PER_DUE_TIME } from './scheduler-service';
export { JOB_ATTEMPTS_TABLE, JOB_CURSORS_TABLE } from './job-run-store';

export interface ScheduledJob {
  readonly name: string;
  /** Returns the next due instant strictly after `after`, or undefined when the job will never run again. */
  nextDueAfter(after: Date): Date | undefined;
  run(dueAt: Date): Promise<void>;
}

export interface JobRunReport {
  /** Due times that ran to completion in this tick. */
  readonly ran: number;
  /** Attempts in this tick that were retries of an earlier failure. */
  readonly retried: number;
  /** Attempts in this tick that failed. */
  readonly failed: number;
}

export interface Scheduler {
  register(job: ScheduledJob): void;
  /** One tick: every registered job gets at most one attempt, for its latest due time at or before `now`. */
  runDueJobs(now: Date): Promise<JobRunReport>;
}

export interface SchedulerDependencies {
  /** The committed tables: the claim of an attempt must be visible to every server copy at once, so no unit of work. */
  readonly database: TableAccess;
  /** Where a failed attempt is reported (the server log); the scheduler never throws for a job's failure. */
  readonly reportFailure: (message: string) => void;
}

/** The composition root builds the scheduler through this one function; nothing else constructs its internals. */
export function createScheduler(dependencies: SchedulerDependencies): Scheduler {
  return new JobScheduler(dependencies);
}
