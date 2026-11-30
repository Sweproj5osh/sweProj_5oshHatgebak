import type { JobRunReport, ScheduledJob, Scheduler, SchedulerDependencies } from './index';
import { JobRunStore, type JobCursorRow } from './job-run-store';

/** A due time is tried this many times, then given up, so one broken due time never blocks the job's later ones. */
export const MAXIMUM_ATTEMPTS_PER_DUE_TIME = 3;

/**
 * When catching up after a long sleep, the latest missed due time is found by stepping from the cursor. A job whose
 * cursor is older than this many steps starts afresh from now instead, so a tick never walks years of minutes.
 */
const MAXIMUM_CATCH_UP_STEPS = 10_000;

/** What one tick decided to do for one job: nothing, a first attempt, or a retry of a failed due time. */
type Decision =
  | { readonly kind: 'nothing' }
  | { readonly kind: 'first attempt'; readonly dueAt: Date }
  | { readonly kind: 'retry'; readonly dueAt: Date; readonly attempt: number };

/**
 * Runs every registered job once per due time (task Z11, ADR-28). Each tick, a job either retries its last failed due
 * time or runs the latest due time at or before now; the attempt is claimed by inserting a unique row, so copies of the
 * server that tick together never run the same due time twice. A due time that failed is retried on later ticks up to
 * MAXIMUM_ATTEMPTS_PER_DUE_TIME, then given up and reported.
 */
export class JobScheduler implements Scheduler {
  private readonly jobs: ScheduledJob[] = [];
  private readonly runs: JobRunStore;
  private readonly reportFailure: (message: string) => void;

  constructor(dependencies: SchedulerDependencies) {
    this.runs = new JobRunStore(dependencies.database);
    this.reportFailure = dependencies.reportFailure;
  }

  register(job: ScheduledJob): void {
    if (this.jobs.some((registered) => registered.name === job.name)) {
      throw new Error(`A job named ${job.name} is already registered`);
    }
    this.jobs.push(job);
  }

  async runDueJobs(now: Date): Promise<JobRunReport> {
    const report = { ran: 0, retried: 0, failed: 0 };
    for (const job of this.jobs) {
      const outcome = await this.tick(job, now);
      report.ran += outcome.ran;
      report.retried += outcome.retried;
      report.failed += outcome.failed;
    }
    return report;
  }

  private async tick(job: ScheduledJob, now: Date): Promise<JobRunReport> {
    const { cursor, calendarStartsAt } = await this.cursorOf(job, now);
    const decision = decide(job, cursor, calendarStartsAt, now);
    if (decision.kind === 'nothing') {
      return { ran: 0, retried: 0, failed: 0 };
    }
    const attempt = decision.kind === 'retry' ? decision.attempt : 1;
    const retried = decision.kind === 'retry' ? 1 : 0;
    const succeeded = await this.attempt(job, cursor, decision.dueAt, attempt, now);
    return succeeded === undefined ? { ran: 0, retried: 0, failed: 0 } : { ran: succeeded ? 1 : 0, retried, failed: succeeded ? 0 : 1 };
  }

  /**
   * Where the job's calendar continues from. A job seen for the first time counts from just before this tick, so a job
   * due at this very moment runs now and a repeating job first runs one period later; the tick is written down as its
   * last due time, so later ticks count from it.
   */
  private async cursorOf(job: ScheduledJob, now: Date): Promise<{ cursor: JobCursorRow; calendarStartsAt: Date }> {
    const known = await this.runs.cursorOf(job.name);
    if (known !== undefined) {
      return { cursor: known, calendarStartsAt: new Date(known.lastDueAt ?? now) };
    }
    const fresh: JobCursorRow = { jobName: job.name, lastDueAt: now.toISOString() };
    await this.runs.saveCursor(fresh);
    return { cursor: fresh, calendarStartsAt: justBefore(now) };
  }

  /** Undefined when another copy holds the attempt; otherwise whether the run succeeded. */
  private async attempt(job: ScheduledJob, cursor: JobCursorRow, dueAt: Date, attempt: number, now: Date): Promise<boolean | undefined> {
    const dueAtText = dueAt.toISOString();
    const row = { jobName: job.name, dueAt: dueAtText, attempt, state: 'running' as const, startedAt: now.toISOString() };
    if (!(await this.runs.claim(row))) {
      return undefined;
    }
    try {
      await job.run(dueAt);
    } catch (error) {
      await this.runs.finish({ ...row, state: 'failed', finishedAt: now.toISOString(), error: describe(error) });
      await this.recordFailure(job, cursor, dueAtText, attempt, error);
      return false;
    }
    await this.runs.finish({ ...row, state: 'done', finishedAt: now.toISOString() });
    await this.runs.saveCursor({ jobName: job.name, lastDueAt: dueAtText });
    return true;
  }

  private async recordFailure(job: ScheduledJob, cursor: JobCursorRow, dueAt: string, attempt: number, error: unknown): Promise<void> {
    this.reportFailure(`Job ${job.name} failed for ${dueAt} (attempt ${attempt} of ${MAXIMUM_ATTEMPTS_PER_DUE_TIME}): ${describe(error)}`);
    if (attempt < MAXIMUM_ATTEMPTS_PER_DUE_TIME) {
      await this.runs.saveCursor({ ...cursor, pendingRetry: { dueAt, attempts: attempt } });
      return;
    }
    this.reportFailure(`Job ${job.name} gave up on ${dueAt} after ${attempt} attempts`);
    await this.runs.saveCursor({ jobName: job.name, lastDueAt: dueAt });
  }
}

function decide(job: ScheduledJob, cursor: JobCursorRow, calendarStartsAt: Date, now: Date): Decision {
  if (cursor.pendingRetry !== undefined) {
    return { kind: 'retry', dueAt: new Date(cursor.pendingRetry.dueAt), attempt: cursor.pendingRetry.attempts + 1 };
  }
  const dueAt = latestDueAtOrBefore(job, calendarStartsAt, now);
  return dueAt === undefined ? { kind: 'nothing' } : { kind: 'first attempt', dueAt };
}

/** The latest due time after `after` and at or before `now`, stepping through the job's own calendar. */
function latestDueAtOrBefore(job: ScheduledJob, after: Date, now: Date): Date | undefined {
  let latest: Date | undefined;
  let candidate = job.nextDueAfter(after);
  for (let steps = 0; candidate !== undefined && candidate.getTime() <= now.getTime(); steps += 1) {
    if (steps >= MAXIMUM_CATCH_UP_STEPS) {
      return latestDueAtOrBefore(job, justBefore(now), now);
    }
    latest = candidate;
    candidate = job.nextDueAfter(candidate);
  }
  return latest;
}

function justBefore(now: Date): Date {
  return new Date(now.getTime() - 1);
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
