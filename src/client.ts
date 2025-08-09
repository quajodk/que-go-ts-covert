// NOTE: We are using 'any' as a placeholder for pg types because of dependency installation issues.
// This should be replaced with the correct types from the 'pg' library.
import { Pool, PoolClient } from 'pg';
import {
  sqlInsertJob,
  sqlLockJob,
  sqlUnlockJob,
  sqlCheckJob,
  sqlDeleteJob,
  sqlSetError,
} from './sql';
import { power } from './util';

export interface Job {
  id?: number;
  queue?: string;
  priority?: number;
  runAt?: Date;
  type: string;
  args: any[];
  errorCount?: number;
  lastError?: string;
}

export class LockedJob implements Job {
  id: number;
  queue: string;
  priority: number;
  runAt: Date;
  type: string;
  args: any[];
  errorCount: number;
  lastError: string;

  private client: PoolClient;
  private deleted = false;

  constructor(job: Job, client: PoolClient) {
    this.id = job.id!;
    this.queue = job.queue!;
    this.priority = job.priority!;
    this.runAt = job.runAt!;
    this.type = job.type;
    this.args = job.args;
    this.errorCount = job.errorCount!;
    this.lastError = job.lastError!;
    this.client = client;
  }

  async delete(): Promise<void> {
    if (this.deleted) {
      return;
    }
    await this.client.query(sqlDeleteJob, [this.queue, this.priority, this.runAt, this.id]);
    this.deleted = true;
  }

  done(): void {
    if (!this.client) {
      return;
    }
    this.client.query(sqlUnlockJob, [this.id]);
    this.client.release();
    this.client = null as any;
  }

  async error(message: string): Promise<void> {
    const errorCount = this.errorCount + 1;
    const delay = power(errorCount, 4) + 3; // TODO: configurable delay
    await this.client.query(sqlSetError, [errorCount, delay, message, this.queue, this.priority, this.runAt, this.id]);
  }

  conn(): PoolClient {
    return this.client;
  }
}

const maxLockJobAttempts = 10;

export class Client {
  private pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async enqueue(job: Job): Promise<void> {
    const {
      queue = '',
      priority = 100,
      runAt = new Date(),
      type,
      args = [],
    } = job;

    if (!type) {
      throw new Error('Job type must be specified');
    }

    await this.pool.query(sqlInsertJob, [queue, priority, runAt, type, JSON.stringify(args)]);
  }

  async enqueueInTx(job: Job, tx: PoolClient): Promise<void> {
    const {
      queue = '',
      priority = 100,
      runAt = new Date(),
      type,
      args = [],
    } = job;

    if (!type) {
      throw new Error('Job type must be specified');
    }

    await tx.query(sqlInsertJob, [queue, priority, runAt, type, JSON.stringify(args)]);
  }

  async lockJob(queue = ''): Promise<LockedJob | null> {
    const client = await this.pool.connect();

    for (let i = 0; i < maxLockJobAttempts; i++) {
      const { rows } = await client.query(sqlLockJob, [queue]);
      if (rows.length === 0) {
        client.release();
        return null;
      }

      const jobData = rows[0];
      const job = {
        id: jobData.job_id,
        queue: jobData.queue,
        priority: jobData.priority,
        runAt: jobData.run_at,
        type: jobData.type,
        args: jobData.args,
        errorCount: jobData.error_count,
        lastError: jobData.last_error,
      };

      // Race condition check
      const { rows: checkRows } = await client.query(sqlCheckJob, [job.queue, job.priority, job.runAt, job.id]);
      if (checkRows.length > 0) {
        return new LockedJob(job, client);
      } else {
        // Job was deleted between locking and checking, so unlock and retry
        await client.query(sqlUnlockJob, [job.id]);
        continue;
      }
    }

    client.release();
    throw new Error('Maximum number of LockJob attempts reached');
  }
}
