import { Client, LockedJob } from './client';

export type WorkFn = (job: LockedJob) => Promise<void>;
export type WorkMap = { [type: string]: WorkFn };

const defaultWakeInterval = 5000; // 5 seconds

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export class Worker {
  public interval: number;
  public queue: string;

  private client: Client;
  private workMap: WorkMap;
  private running = false;
  private runningPromise: Promise<void> | null = null;

  constructor(client: Client, workMap: WorkMap) {
    this.client = client;
    this.workMap = workMap;
    this.interval = Number(process.env.QUE_WAKE_INTERVAL) || defaultWakeInterval;
    this.queue = process.env.QUE_QUEUE || '';
  }

  async workOne(): Promise<boolean> {
    const job = await this.client.lockJob(this.queue);
    if (!job) {
      return false;
    }

    try {
      const workFn = this.workMap[job.type];
      if (!workFn) {
        throw new Error(`Unknown job type: ${job.type}`);
      }

      await workFn(job);
      await job.delete();
      console.log(`event=job_worked job_id=${job.id} job_type=${job.type}`);
    } catch (err: any) {
      console.error(`event=job_error job_id=${job.id} job_type=${job.type} error=${err.message}`);
      await job.error(err.stack || err.message);
    } finally {
      job.done();
    }

    return true;
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    this.runningPromise = this.workLoop();
  }

  async stop(): Promise<void> {
    if (!this.running) {
      return;
    }
    this.running = false;
    if (this.runningPromise) {
      await this.runningPromise;
    }
  }

  private async workLoop(): Promise<void> {
    while (this.running) {
      const didWork = await this.workOne();
      if (!didWork) {
        await sleep(this.interval);
      }
    }
  }
}

export class WorkerPool {
  private workers: Worker[] = [];
  private running = false;

  constructor(client: Client, workMap: WorkMap, count: number) {
    for (let i = 0; i < count; i++) {
      this.workers.push(new Worker(client, workMap));
    }
  }

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    for (const worker of this.workers) {
      worker.start();
    }
  }

  async stop(): Promise<void> {
    if (!this.running) {
      return;
    }
    this.running = false;
    await Promise.all(this.workers.map(w => w.stop()));
  }
}
