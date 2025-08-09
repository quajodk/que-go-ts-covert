# que-ts

A TypeScript port of [Chris Hanks][chanks]' [Ruby Que queuing library][ruby-que] for PostgreSQL. This is a conversion of the [que-go][que-go] project.

## Overview

Que-ts is a queuing library for TypeScript that uses PostgreSQL's advisory locks for speed and reliability. It is designed to be interoperable with the original Ruby `que` library, so you can enqueue jobs from a Ruby on Rails application and process them with TypeScript workers, or vice-versa.

## Features

-   **PostgreSQL Backend:** All job coordination is handled by PostgreSQL.
-   **Advisory Locks:** Uses session-level advisory locks to ensure that only one worker can process a job at a time.
-   **Transactional Control:** Enqueue jobs within a transaction to ensure that they are only queued if the transaction commits.
-   **Scheduled Jobs:** Set a time in the future for a job to run.
-   **Error Handling:** Jobs that fail are automatically retried with an exponential backoff.
-   **Worker Pool:** Run multiple workers concurrently to process jobs in parallel.

## Installation

```bash
npm install que-ts
```

*Note: This package is not yet published to npm. The above is the intended installation method.*

You will also need to install `pg` and `typescript`.

```bash
npm install pg typescript
npm install --save-dev @types/pg @types/node
```

## Usage

### Schema

First, you need to create the `que_jobs` table in your PostgreSQL database. The schema is defined in `src/schema.sql`.

### Enqueuing Jobs

```typescript
import { Client } from './src/client';
import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const client = new Client(pool);

async function enqueueJob() {
  await client.enqueue({
    type: 'myJob',
    args: [1, 'test'],
  });
}
```

### Processing Jobs

```typescript
import { Client } from './src/client';
import { WorkerPool, WorkMap } from './src/worker';
import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

const client = new Client(pool);

const workMap: WorkMap = {
  'myJob': async (job) => {
    console.log('Processing job:', job.id, job.args);
    // Do some work...
  },
};

const workerPool = new WorkerPool(client, workMap, 10); // 10 workers

workerPool.start();

console.log('Workers started...');

// To gracefully shutdown
// await workerPool.stop();
```

[chanks]: https://github.com/chanks
[ruby-que]: https://github.com/chanks/que
[que-go]: https://github.com/bgentry/que-go
