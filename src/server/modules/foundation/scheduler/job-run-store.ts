import type { TableAccess } from '../../../shared/unit-of-work';

/** The module's two tables, in the foundation schema: one row per attempt, and one cursor per job. */
export const JOB_ATTEMPTS_TABLE = 'foundation_job_attempts';
export const JOB_CURSORS_TABLE = 'foundation_job_cursors';

export type AttemptState = 'running' | 'done' | 'failed';

/** One attempt to run one job for one due time. Its key is unique, so inserting it claims the attempt (ADR-28). */
export interface JobAttemptRow {
  readonly jobName: string;
  readonly dueAt: string;
  readonly attempt: number;
  readonly state: AttemptState;
  readonly startedAt: string;
  readonly finishedAt?: string;
  readonly error?: string;
}

/** A due time whose last attempt failed and may still be retried. */
export interface PendingRetry {
  readonly dueAt: string;
  readonly attempts: number;
}

/** Where one job stands: the last due time it finished with (done or given up), and a retry still owed, if any. */
export interface JobCursorRow {
  readonly jobName: string;
  readonly lastDueAt?: string;
  readonly pendingRetry?: PendingRetry;
}

export function attemptKey(jobName: string, dueAt: string, attempt: number): string {
  return `${jobName}@${dueAt}#${attempt}`;
}

/**
 * The attempts and cursors over the committed tables. `claim` is the one step that matters across server copies: the
 * insert of a key that already exists is refused by the table, so exactly one copy runs one attempt of one due time.
 */
export class JobRunStore {
  constructor(private readonly tables: TableAccess) {}

  async cursorOf(jobName: string): Promise<JobCursorRow | undefined> {
    return this.tables.read<JobCursorRow>(JOB_CURSORS_TABLE, jobName);
  }

  /** Two copies may write a job's first cursor at once; the one whose insert loses replaces instead. */
  async saveCursor(cursor: JobCursorRow): Promise<void> {
    const existing = await this.cursorOf(cursor.jobName);
    if (existing !== undefined) {
      await this.tables.replace(JOB_CURSORS_TABLE, cursor.jobName, cursor);
      return;
    }
    try {
      await this.tables.insert(JOB_CURSORS_TABLE, cursor.jobName, cursor);
    } catch (error) {
      if (!isAlreadyClaimed(error)) {
        throw error;
      }
      await this.tables.replace(JOB_CURSORS_TABLE, cursor.jobName, cursor);
    }
  }

  /** True when this call claimed the attempt; false when another copy already holds it. */
  async claim(attempt: JobAttemptRow): Promise<boolean> {
    try {
      await this.tables.insert(JOB_ATTEMPTS_TABLE, attemptKey(attempt.jobName, attempt.dueAt, attempt.attempt), attempt);
      return true;
    } catch (error) {
      if (isAlreadyClaimed(error)) {
        return false;
      }
      throw error;
    }
  }

  async finish(attempt: JobAttemptRow): Promise<void> {
    await this.tables.replace(JOB_ATTEMPTS_TABLE, attemptKey(attempt.jobName, attempt.dueAt, attempt.attempt), attempt);
  }
}

/** The refusal `TableAccess.insert` raises for a key already held (postgres-database.ts). */
function isAlreadyClaimed(error: unknown): boolean {
  return error instanceof Error && error.message.includes('already holds a row with the key');
}
