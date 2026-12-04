import { randomUUID } from 'node:crypto'
import { logger } from './logger'

import { PooledClient } from '#/db/pool.server'
import type { QueryResultRow } from 'pg'

import { env } from '#/env.server'
import {
  failStuckPipelineRun,
  resumePipelineRun,
  runPipelineExecution,
} from './pipeline-execute.server'
import type {
  PipelineExecuteDeps,
  PipelineExecuteReport,
} from './pipeline-execute.server'

export interface QueueConnection {
  query: <T extends QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: T[]; rowCount?: number | null }>
  end: () => Promise<void>
}

export type PipelineJobKind = 'execute' | 'resume'

export interface PipelineJobPayload {
  readonly answer?: unknown
}

export interface PipelineJob {
  id: string
  runId: string
  workspaceId: string
  kind: PipelineJobKind
  actorUserId: string
  payload: PipelineJobPayload
  attempts: number
  maxAttempts: number
}

export interface PipelineJobState {
  kind: PipelineJobKind
  state: 'queued' | 'claimed' | 'done' | 'dead'
  attempts: number
  maxAttempts: number
  availableAt: string
  claimedAt: string | null
  leaseExpiresAt: string | null
  lastError: string | null
  enqueuedAt: string
  finishedAt: string | null
}

export const JOB_LEASE_SECONDS = 120
const POLL_INTERVAL_MS = 2_000
const ORPHAN_SCAN_INTERVAL_MS = 30_000

const PERMANENT_ERROR_CODES = new Set([
  'workspace_membership_required',
  'run_not_found',
])

interface JobRow {
  id: string
  run_id: string
  workspace_id: string
  kind: PipelineJobKind
  actor_user_id: string
  payload: PipelineJobPayload
  attempts: number
  max_attempts: number
}

function toJob(row: JobRow): PipelineJob {
  return {
    id: row.id,
    runId: row.run_id,
    workspaceId: row.workspace_id,
    kind: row.kind,
    actorUserId: row.actor_user_id,
    payload: row.payload,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
  }
}

export async function enqueuePipelineRun(
  conn: QueueConnection,
  runId: string,
): Promise<void> {
  await conn.query(
    `INSERT INTO internal.pipeline_run_jobs(run_id, workspace_id, kind, actor_user_id)
     SELECT r.id, r.workspace_id, 'execute', r.actor_user_id
       FROM api.pipeline_runs r
      WHERE r.id = $1 AND r.status = 'running' AND r.actor_user_id IS NOT NULL
     ON CONFLICT DO NOTHING`,
    [runId],
  )
}

export async function enqueuePipelineResume(
  conn: QueueConnection,
  input: {
    runId: string
    workspaceId: string
    actorUserId: string
    answer: unknown
  },
): Promise<boolean> {
  await conn.query(
    `UPDATE internal.pipeline_run_jobs
        SET state = 'done', finished_at = now(), claimed_by = NULL,
            lease_expires_at = NULL, last_error = 'Superseded by a resumption.'
      WHERE run_id = $1 AND kind = 'execute' AND state IN ('queued', 'claimed')
        AND EXISTS (SELECT 1 FROM api.pipeline_runs r
                     WHERE r.id = $1 AND r.status = 'waiting')`,
    [input.runId],
  )

  const { rowCount } = await conn.query(
    `INSERT INTO internal.pipeline_run_jobs(run_id, workspace_id, kind, actor_user_id, payload)
     VALUES ($1, $2, 'resume', $3, $4::jsonb)
     ON CONFLICT DO NOTHING`,
    [
      input.runId,
      input.workspaceId,
      input.actorUserId,
      JSON.stringify({ answer: input.answer }),
    ],
  )

  return (rowCount ?? 0) > 0
}

export async function getPipelineJobState(
  conn: QueueConnection,
  runId: string,
): Promise<PipelineJobState | null> {
  const { rows } = await conn.query<{
    kind: PipelineJobKind
    state: PipelineJobState['state']
    attempts: number
    max_attempts: number
    available_at: Date
    claimed_at: Date | null
    lease_expires_at: Date | null
    last_error: string | null
    enqueued_at: Date
    finished_at: Date | null
  }>(
    `SELECT kind, state, attempts, max_attempts, available_at, claimed_at,
            lease_expires_at, last_error, enqueued_at, finished_at
       FROM internal.pipeline_run_jobs
      WHERE run_id = $1
      ORDER BY enqueued_at DESC LIMIT 1`,
    [runId],
  )

  const row = rows.at(0)

  if (!row) return null
  const iso = (value: Date | null) => (value ? value.toISOString() : null)

  return {
    kind: row.kind,
    state: row.state,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    availableAt: row.available_at.toISOString(),
    claimedAt: iso(row.claimed_at),
    leaseExpiresAt: iso(row.lease_expires_at),
    lastError: row.last_error,
    enqueuedAt: row.enqueued_at.toISOString(),
    finishedAt: iso(row.finished_at),
  }
}

export async function claimPipelineJob(
  conn: QueueConnection,
  workerId: string,
  leaseSeconds: number = JOB_LEASE_SECONDS,
): Promise<PipelineJob | null> {
  const { rows } = await conn.query<JobRow>(
    `WITH next AS (
       SELECT id FROM internal.pipeline_run_jobs
        WHERE (state = 'queued' AND available_at <= now())
           OR (state = 'claimed' AND lease_expires_at < now() AND attempts < max_attempts)
        ORDER BY available_at, enqueued_at
        FOR UPDATE SKIP LOCKED
        LIMIT 1
     )
     UPDATE internal.pipeline_run_jobs j
        SET state = 'claimed', claimed_by = $1, claimed_at = now(),
            lease_expires_at = now() + make_interval(secs => $2::int),
            attempts = j.attempts + 1
       FROM next
      WHERE j.id = next.id
      RETURNING j.id, j.run_id, j.workspace_id, j.kind, j.actor_user_id,
                j.payload, j.attempts, j.max_attempts`,
    [workerId, leaseSeconds],
  )

  const row = rows.at(0)

  return row ? toJob(row) : null
}

export async function heartbeatPipelineJob(
  conn: QueueConnection,
  jobId: string,
  workerId: string,
  leaseSeconds: number = JOB_LEASE_SECONDS,
): Promise<boolean> {
  const { rowCount } = await conn.query(
    `UPDATE internal.pipeline_run_jobs
        SET lease_expires_at = now() + make_interval(secs => $3::int)
      WHERE id = $1 AND claimed_by = $2 AND state = 'claimed'`,
    [jobId, workerId, leaseSeconds],
  )

  return (rowCount ?? 0) > 0
}

async function finishJob(
  conn: QueueConnection,
  job: PipelineJob,
  workerId: string,
  state: 'done' | 'dead',
  lastError: string | null,
): Promise<void> {
  await conn.query(
    `UPDATE internal.pipeline_run_jobs
        SET state = $3, finished_at = now(), claimed_by = NULL,
            lease_expires_at = NULL, last_error = $4
      WHERE id = $1 AND claimed_by = $2 AND state = 'claimed'`,
    [job.id, workerId, state, lastError],
  )
}

async function releaseJob(
  conn: QueueConnection,
  job: PipelineJob,
  workerId: string,
  delaySeconds: number,
  lastError: string | null,
  countAttempt: boolean,
): Promise<void> {
  await conn.query(
    `UPDATE internal.pipeline_run_jobs
        SET state = 'queued', claimed_by = NULL, lease_expires_at = NULL,
            available_at = now() + make_interval(secs => $3::int),
            attempts = CASE WHEN $5::boolean THEN attempts ELSE greatest(attempts - 1, 0) END,
            last_error = $4
      WHERE id = $1 AND claimed_by = $2 AND state = 'claimed'`,
    [job.id, workerId, delaySeconds, lastError, countAttempt],
  )
}

export function retryDelaySeconds(attempt: number): number {
  return 10 * attempt * attempt
}

export interface PipelineWorkerDeps {
  connect: () => Promise<QueueConnection>
  execute: (actor: string, runId: string) => Promise<PipelineExecuteReport>
  resume: (
    actor: string,
    runId: string,
    // oxlint-disable-next-line anti-slop/no-unknown-parameters -- The answer is opaque JSON owned by the pipeline executor: this worker carries it from the queue payload to the executor and never reads it.
    answer: unknown,
  ) => Promise<PipelineExecuteReport>

  failRun: (runId: string, code: string, message: string) => Promise<void>
  workerId: string
  leaseSeconds?: number

  busyDelaySeconds?: number
}

export async function reapAbandonedJobs(
  conn: QueueConnection,
  deps: Pick<PipelineWorkerDeps, 'failRun'>,
): Promise<number> {
  const { rows } = await conn.query<{ run_id: string }>(
    `UPDATE internal.pipeline_run_jobs
        SET state = 'dead', finished_at = now(), claimed_by = NULL,
            lease_expires_at = NULL,
            last_error = 'The worker executing this run stopped responding.'
      WHERE state = 'claimed' AND lease_expires_at < now() AND attempts >= max_attempts
      RETURNING run_id`,
  )

  for (const row of rows)
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each abandoned job is failed in its own call and a refusal is swallowed, so the remaining jobs still get their turn.
    await deps
      .failRun(
        row.run_id,
        'worker_lost',
        'The worker executing this run stopped responding and no attempts remain.',
      )
      .catch(() => {})

  return rows.length
}

export async function adoptOrphanedRuns(
  conn: QueueConnection,
): Promise<number> {
  const { rowCount } = await conn.query(
    `INSERT INTO internal.pipeline_run_jobs(run_id, workspace_id, kind, actor_user_id)
     SELECT r.id, r.workspace_id, 'execute', r.actor_user_id
       FROM api.pipeline_runs r
      WHERE r.status = 'running' AND r.actor_user_id IS NOT NULL
        AND r.started_at < now() - interval '30 seconds'
        AND NOT EXISTS (SELECT 1 FROM internal.pipeline_run_jobs j WHERE j.run_id = r.id)
     ON CONFLICT DO NOTHING`,
  )

  return rowCount ?? 0
}

async function runStatus(
  conn: QueueConnection,
  runId: string,
): Promise<string | null> {
  const { rows } = await conn.query<{ status: string }>(
    'SELECT status FROM api.pipeline_runs WHERE id = $1',
    [runId],
  )

  return rows.at(0)?.status ?? null
}

export async function processPipelineJob(
  conn: QueueConnection,
  job: PipelineJob,
  deps: PipelineWorkerDeps,
): Promise<'done' | 'retry' | 'dead' | 'deferred'> {
  const lease = deps.leaseSeconds ?? JOB_LEASE_SECONDS

  const heartbeat = setInterval(
    () =>
      void heartbeatPipelineJob(conn, job.id, deps.workerId, lease).catch(
        () => {},
      ),
    Math.max(1_000, (lease * 1000) / 3),
  )

  heartbeat.unref()
  let report: PipelineExecuteReport | null = null
  let thrown: string | null = null

  try {
    report =
      job.kind === 'resume'
        ? await deps.resume(job.actorUserId, job.runId, job.payload.answer)
        : await deps.execute(job.actorUserId, job.runId)
  } catch (error) {
    thrown = error instanceof Error ? error.message : String(error)
  } finally {
    clearInterval(heartbeat)
  }

  const status = await runStatus(conn, job.runId)
  const errorMessage = thrown ?? report?.errorMessage ?? null
  const errorCode = report?.errorCode

  if (
    !thrown &&
    (report?.errorCode === 'run_not_running' ||
      report?.errorCode === 'workspace_busy')
  ) {
    await releaseJob(
      conn,
      job,
      deps.workerId,
      deps.busyDelaySeconds ?? 5,
      errorMessage,
      false,
    )

    return 'deferred'
  }

  if (status !== 'running') {
    await finishJob(
      conn,
      job,
      deps.workerId,
      'done',
      report?.ok ? null : errorMessage,
    )

    return 'done'
  }

  if (!thrown && report?.ok && job.kind === 'resume') {
    await finishJob(conn, job, deps.workerId, 'done', null)

    return 'done'
  }

  const permanent =
    errorCode !== undefined && PERMANENT_ERROR_CODES.has(errorCode)

  if (permanent || job.attempts >= job.maxAttempts) {
    await finishJob(conn, job, deps.workerId, 'dead', errorMessage)
    await deps
      .failRun(
        job.runId,
        errorCode ?? 'job_failed',
        errorMessage ?? 'The pipeline run could not be executed.',
      )
      .catch(() => {})

    return 'dead'
  }

  await releaseJob(
    conn,
    job,
    deps.workerId,
    retryDelaySeconds(job.attempts),
    errorMessage,
    true,
  )

  return 'retry'
}

export async function runPipelineJobs(
  deps: PipelineWorkerDeps,
  options: { concurrency?: number; maxJobs?: number } = {},
): Promise<number> {
  const concurrency = options.concurrency ?? 1
  const maxJobs = options.maxJobs ?? Number.POSITIVE_INFINITY
  const claimConn = await deps.connect()
  let processed = 0
  let claimed = 0
  let drained = false
  const lanes: Array<Promise<void>> = []

  try {
    await reapAbandonedJobs(claimConn, deps)

    const lane = async () => {
      const conn = await deps.connect()

      try {
        while (!drained && claimed < maxJobs) {
          const job = await claimPipelineJob(
            claimConn,
            deps.workerId,
            deps.leaseSeconds,
          )

          if (!job) {
            drained = true

            return
          }

          claimed += 1
          await processPipelineJob(conn, job, deps)
          processed += 1
        }
      } finally {
        await conn.end().catch(() => {})
      }
    }

    for (let i = 0; i < concurrency; i += 1) lanes.push(lane())
    await Promise.all(lanes)
  } finally {
    await claimConn.end().catch(() => {})
  }

  return processed
}

async function connectQueue(): Promise<QueueConnection> {
  const client = new PooledClient({ connectionString: env.DATABASE_URL })
  await client.connect()

  return {
    query: async (text, values = []) => client.query(text, values),
    end: () => client.end(),
  }
}

function executeDeps(actor: string): PipelineExecuteDeps {
  return {
    getSession: async () => ({ user: { id: actor } }),
    connect: async () => {
      const client = new PooledClient({ connectionString: env.DATABASE_URL })
      await client.connect()

      return {
        query: async (text, values = []) => client.query(text, values),
        begin: () => client.query('BEGIN').then(() => undefined),
        commit: () => client.query('COMMIT').then(() => undefined),
        rollback: () => client.query('ROLLBACK').then(() => undefined),
        end: () => client.end(),
      }
    },
  }
}

export function createPipelineWorkerDeps(
  workerId: string = `${process.env.HOSTNAME ?? 'worker'}:${process.pid}:${randomUUID().slice(0, 8)}`,
): PipelineWorkerDeps {
  return {
    connect: connectQueue,
    workerId,
    execute: (actor, runId) =>
      runPipelineExecution(actor, runId, executeDeps(actor)),
    resume: (actor, runId, answer) =>
      resumePipelineRun(actor, runId, answer, executeDeps(actor)),
    failRun: (runId, code, message) =>
      failStuckPipelineRun(executeDeps('system'), runId, code, message),
  }
}

let wake: (() => void) | null = null

export function wakePipelineWorker(): void {
  wake?.()
}

let stopWorker: (() => void) | null = null
const startedGlobalKey = '__sheetbasePipelineWorkerStarted'

interface WorkerGuard {
  [startedGlobalKey]?: boolean
}

function workerGuard(): WorkerGuard {
  // SAFETY: `globalThis` is the process global object, and this module alone

  return globalThis as WorkerGuard
}

export function startPipelineWorker(
  deps: PipelineWorkerDeps = createPipelineWorkerDeps(),
): void {
  if (typeof window !== 'undefined') return

  if (
    process.env.NODE_ENV === 'test' ||
    process.env.VITEST === 'true' ||
    process.env.SHEETBASE_PIPELINE_WORKER === 'false'
  ) {
    return
  }

  const guard = workerGuard()

  if (guard[startedGlobalKey]) return
  guard[startedGlobalKey] = true

  const parsed = Number.parseInt(
    process.env.PIPELINE_WORKER_CONCURRENCY ?? '',
    10,
  )

  const concurrency = Number.isFinite(parsed)
    ? Math.min(Math.max(parsed, 1), 8)
    : 2

  let stopped = false
  stopWorker = () => {
    stopped = true
    wake?.()
  }

  let lastAdopted = 0

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, ms)
      timer.unref()
      wake = () => {
        clearTimeout(timer)
        resolve()
      }
    })

  void (async () => {
    await sleep(2_000)

    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    while (!stopped) {
      try {
        if (Date.now() - lastAdopted > ORPHAN_SCAN_INTERVAL_MS) {
          lastAdopted = Date.now()
          const conn = await deps.connect()

          try {
            await adoptOrphanedRuns(conn)
          } finally {
            await conn.end().catch(() => {})
          }
        }

        const processed = await runPipelineJobs(deps, { concurrency })

        if (processed === 0) await sleep(POLL_INTERVAL_MS)
      } catch (error) {
        logger.warn('pipeline worker pass failed', {
          error: error instanceof Error ? error.message : String(error),
        })
        await sleep(POLL_INTERVAL_MS * 5)
      }
    }
  })()
}

export function stopPipelineWorker(): void {
  stopWorker?.()
}
