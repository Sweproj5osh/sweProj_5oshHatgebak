import { describe, expect, it } from 'vitest';
import { freshTestDatabase } from '../../../test-support/postgres-test-database';
import { createScheduler, MAXIMUM_ATTEMPTS_PER_DUE_TIME, type ScheduledJob } from './index';

const NOW = new Date('2026-11-30T20:00:00Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** A job that remembers every due time it ran for, and can be told to fail a number of times first. */
class RecordingJob implements ScheduledJob {
  readonly runs: Date[] = [];
  private failuresLeft = 0;

  constructor(
    readonly name: string,
    private readonly dueTimes: (after: Date) => Date | undefined,
  ) {}

  failingFirst(times: number): this {
    this.failuresLeft = times;
    return this;
  }

  nextDueAfter(after: Date): Date | undefined {
    return this.dueTimes(after);
  }

  async run(dueAt: Date): Promise<void> {
    await Promise.resolve();
    if (this.failuresLeft > 0) {
      this.failuresLeft -= 1;
      throw new Error(`${this.name} failed on purpose`);
    }
    this.runs.push(dueAt);
  }
}

const dueOnceAt = (moment: Date) => (after: Date) => (after.getTime() < moment.getTime() ? moment : undefined);
const everyMinute = (after: Date) => new Date(after.getTime() + MINUTE);

function setUp() {
  const database = freshTestDatabase();
  const failures: string[] = [];
  const scheduler = createScheduler({ database, reportFailure: (message) => failures.push(message) });
  return { database, scheduler, failures };
}

describe('the scheduler (task Z11)', () => {
  it('runs a job due now and leaves a job due tomorrow for tomorrow', async () => {
    const { scheduler } = setUp();
    const today = new RecordingJob('today', dueOnceAt(NOW));
    const tomorrow = new RecordingJob('tomorrow', dueOnceAt(new Date(NOW.getTime() + DAY)));
    scheduler.register(today);
    scheduler.register(tomorrow);

    expect(await scheduler.runDueJobs(NOW)).toEqual({ ran: 1, retried: 0, failed: 0 });
    expect(today.runs).toEqual([NOW]);
    expect(tomorrow.runs).toEqual([]);

    expect(await scheduler.runDueJobs(new Date(NOW.getTime() + DAY))).toEqual({ ran: 1, retried: 0, failed: 0 });
    expect(tomorrow.runs).toEqual([new Date(NOW.getTime() + DAY)]);
  });

  it('never runs a job twice for one due time, even on a second tick at the same moment', async () => {
    const { scheduler } = setUp();
    const job = new RecordingJob('once', dueOnceAt(NOW));
    scheduler.register(job);

    await scheduler.runDueJobs(NOW);
    expect(await scheduler.runDueJobs(NOW)).toEqual({ ran: 0, retried: 0, failed: 0 });
    expect(await scheduler.runDueJobs(new Date(NOW.getTime() + MINUTE))).toEqual({ ran: 0, retried: 0, failed: 0 });
    expect(job.runs).toEqual([NOW]);
  });

  it('runs a due time once across two server copies that tick at the same moment', async () => {
    const { database } = setUp();
    const copies = [1, 2, 3].map(() => {
      const job = new RecordingJob('shared', dueOnceAt(NOW));
      const scheduler = createScheduler({ database, reportFailure: () => undefined });
      scheduler.register(job);
      return { job, scheduler };
    });

    const reports = await Promise.all(copies.map(({ scheduler }) => scheduler.runDueJobs(NOW)));

    const totalRuns = copies.reduce((count, { job }) => count + job.runs.length, 0);
    expect(totalRuns).toBe(1);
    expect(reports.reduce((count, report) => count + report.ran, 0)).toBe(1);
    console.log(`Z11 report: ${copies.length} copies ticking at once, jobs run ${totalRuns}, duplicates ${totalRuns - 1}`);
  });

  it('retries a failed job on the next tick and reports the failure', async () => {
    const { scheduler, failures } = setUp();
    const job = new RecordingJob('flaky', dueOnceAt(NOW)).failingFirst(1);
    scheduler.register(job);

    expect(await scheduler.runDueJobs(NOW)).toEqual({ ran: 0, retried: 0, failed: 1 });
    expect(failures).toEqual(['Job flaky failed for 2026-11-30T20:00:00.000Z (attempt 1 of 3): flaky failed on purpose']);

    expect(await scheduler.runDueJobs(new Date(NOW.getTime() + MINUTE))).toEqual({ ran: 1, retried: 1, failed: 0 });
    expect(job.runs).toEqual([NOW]);
  });

  it('gives a due time up after the maximum attempts and moves on to the next one', async () => {
    const { scheduler, failures } = setUp();
    const job = new RecordingJob('broken', everyMinute).failingFirst(MAXIMUM_ATTEMPTS_PER_DUE_TIME);
    scheduler.register(job);
    await scheduler.runDueJobs(NOW);
    const firstDue = new Date(NOW.getTime() + MINUTE);

    let tick = firstDue;
    for (let attempt = 1; attempt <= MAXIMUM_ATTEMPTS_PER_DUE_TIME; attempt += 1) {
      expect(await scheduler.runDueJobs(tick)).toEqual({ ran: 0, retried: attempt === 1 ? 0 : 1, failed: 1 });
      tick = new Date(tick.getTime() + MINUTE);
    }
    expect(failures.at(-1)).toBe(`Job broken gave up on 2026-11-30T20:01:00.000Z after ${MAXIMUM_ATTEMPTS_PER_DUE_TIME} attempts`);

    expect(await scheduler.runDueJobs(tick)).toEqual({ ran: 1, retried: 0, failed: 0 });
    expect(job.runs).toEqual([tick]);
  });

  it('runs only the latest missed due time after a gap, not every minute it slept through', async () => {
    const { scheduler } = setUp();
    const job = new RecordingJob('minutely', everyMinute);
    scheduler.register(job);
    await scheduler.runDueJobs(NOW);
    const firstDue = new Date(NOW.getTime() + MINUTE);
    await scheduler.runDueJobs(firstDue);

    const afterTheGap = new Date(firstDue.getTime() + 10 * MINUTE + 1);
    expect(await scheduler.runDueJobs(afterTheGap)).toEqual({ ran: 1, retried: 0, failed: 0 });

    expect(job.runs).toEqual([firstDue, new Date(firstDue.getTime() + 10 * MINUTE)]);
  });

  it('starts a repeating job from registration, so a job every minute first runs a minute later', async () => {
    const { scheduler } = setUp();
    const job = new RecordingJob('minutely', everyMinute);
    scheduler.register(job);

    expect(await scheduler.runDueJobs(NOW)).toEqual({ ran: 0, retried: 0, failed: 0 });
    expect(await scheduler.runDueJobs(new Date(NOW.getTime() + MINUTE))).toEqual({ ran: 1, retried: 0, failed: 0 });
  });
});
