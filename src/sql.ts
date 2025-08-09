export const sqlLockJob = `
  WITH RECURSIVE jobs AS (
    SELECT (j).*, pg_try_advisory_lock((j).job_id) AS locked
    FROM (
      SELECT j
      FROM que_jobs AS j
      WHERE queue = $1::text
      AND run_at <= now()
      ORDER BY priority, run_at, job_id
      LIMIT 1
    ) AS t1
    UNION ALL (
      SELECT (j).*, pg_try_advisory_lock((j).job_id) AS locked
      FROM (
        SELECT (
          SELECT j
          FROM que_jobs AS j
          WHERE queue = $1::text
          AND run_at <= now()
          AND (priority, run_at, job_id) > (jobs.priority, jobs.run_at, jobs.job_id)
          ORDER BY priority, run_at, job_id
          LIMIT 1
        ) AS j
        FROM jobs
        WHERE jobs.job_id IS NOT NULL
        LIMIT 1
      ) AS t1
    )
  )
  SELECT queue, priority, run_at, job_id, job_class AS type, args, error_count
  FROM jobs
  WHERE locked
  LIMIT 1
`;

export const sqlUnlockJob = `
  SELECT pg_advisory_unlock($1)
`;

export const sqlCheckJob = `
  SELECT true AS exists
  FROM   que_jobs
  WHERE  queue    = $1::text
  AND    priority = $2::smallint
  AND    run_at   = $3::timestamptz
  AND    job_id   = $4::bigint
`;

export const sqlSetError = `
  UPDATE que_jobs
  SET error_count = $1::integer,
      run_at      = now() + $2::bigint * '1 second'::interval,
      last_error  = $3::text
  WHERE queue     = $4::text
  AND   priority  = $5::smallint
  AND   run_at    = $6::timestamptz
  AND   job_id    = $7::bigint
`;

export const sqlInsertJob = `
  INSERT INTO que_jobs
  (queue, priority, run_at, job_class, args)
  VALUES
  (coalesce($1::text, ''::text), coalesce($2::smallint, 100::smallint), coalesce($3::timestamptz, now()::timestamptz), $4::text, coalesce($5::json, '[]'::json))
`;

export const sqlDeleteJob = `
  DELETE FROM que_jobs
  WHERE queue    = $1::text
  AND   priority = $2::smallint
  AND   run_at   = $3::timestamz
  AND   job_id   = $4::bigint
`;

export const sqlJobStats = `
  SELECT queue,
         job_class AS type,
         count(*)                    AS count,
         count(locks.job_id)         AS count_working,
         sum((error_count > 0)::int) AS count_errored,
         max(error_count)            AS highest_error_count,
         min(run_at)                 AS oldest_run_at
  FROM que_jobs
  LEFT JOIN (
    SELECT (classid::bigint << 32) + objid::bigint AS job_id
    FROM pg_locks
    WHERE locktype = 'advisory'
  ) locks USING (job_id)
  GROUP BY queue, job_class
  ORDER BY count(*) DESC
`;

export const sqlWorkerStates = `
  SELECT que_jobs.*,
         pg.pid          AS pg_backend_pid,
         pg.state        AS pg_state,
         pg.state_change AS pg_state_changed_at,
         pg.query        AS pg_last_query,
         pg.query_start  AS pg_last_query_started_at,
         pg.xact_start   AS pg_transaction_started_at,
         pg.waiting      AS pg_waiting_on_lock
  FROM que_jobs
  JOIN (
    SELECT (classid::bigint << 32) + objid::bigint AS job_id, pg_stat_activity.*
    FROM pg_locks
    JOIN pg_stat_activity USING (pid)
    WHERE locktype = 'advisory'
  ) pg USING (job_id)
`;
