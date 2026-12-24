import { PgBoss } from 'pg-boss'
import type { ConstructorOptions, Job, SendOptions } from 'pg-boss'
import type { PoolClient } from 'pg'
import { z } from 'zod'

import { getPool } from '#/db/pool.server'
import { env } from '#/env.server'
import { logger } from '#/lib/logger'
import type {
  CataloguedJob,
  JobActor,
  JobClient,
  JobContext,
  JobDefinition,
} from './define'

/** pg-boss keeps its tables here; `scripts/lib/job-queue-schema.mjs` installs them. */
export const JOB_QUEUE_SCHEMA = 'pgboss'

/** The name the worker registers under, which Diagnostics looks for. */
export const WORKER_INSTANCE_NAME = 'sheetbase-worker'

const POLLING_INTERVAL_SECONDS = 2

/**
 * A running job's worker checks in this often. A job whose worker stopped
 * checking in (killed by a deploy, or out of memory) is failed and retried
 * within this time instead of waiting for its expiry.
 */
const JOB_HEARTBEAT_SECONDS = 30

declare global {
  // Set by scripts/serve-production.mjs when the worker only starts when needed.
  var __sheetbaseWakeWorker: (() => void) | undefined
}

const jsonSchema: z.ZodType<z.core.util.JSONType> = z.json()

const envelopeSchema = z.object({
  actor: z.object({ userId: z.string(), workspaceId: z.string() }).nullable(),
  payload: jsonSchema,
})

type Envelope = z.infer<typeof envelopeSchema>

function baseOptions(): ConstructorOptions {
  return {
    connectionString: env.DATABASE_URL,
    schema: JOB_QUEUE_SCHEMA,
    // Migrations install and upgrade the queue's tables; no process races to.
    migrate: false,
    createSchema: false,
    // Each new job would send a NOTIFY, and every NOTIFY in Postgres waits for
    // the others at commit. Polling every two seconds is enough.
    useListenNotify: false,
  }
}

// Sending: any process may send. It never claims or runs a job.
let sender: Promise<PgBoss> | null = null

function senderQueue(): Promise<PgBoss> {
  sender ??= (async () => {
    const boss = new PgBoss({
      ...baseOptions(),
      max: 2,
      application_name: 'sheetbase-jobs-send',
      supervise: false,
      schedule: false,
      registerInstance: false,
    })

    boss.on('error', (error: Error) => {
      logger.warn('job queue error', { error: error.message })
    })

    await boss.start()

    return boss
  })().catch((error) => {
    sender = null
    throw error
  })

  return sender
}

export interface SendJobOptions {
  /** Required for `person` jobs: who the job acts for. */
  actor?: JobActor
  /** At most one queued or running job per key (with the singleton/stately policies). */
  singletonKey?: string
  startAfter?: Date | number
  /**
   * Insert the job inside the caller's open transaction, so it exists only if
   * the save that asked for it commits.
   */
  client?: Pick<PoolClient, 'query'>
}

export async function sendJob<P>(
  definition: JobDefinition<P>,
  payload: P,
  options: SendJobOptions = {},
): Promise<string | null> {
  if (definition.kind === 'person' && !options.actor) {
    throw new Error(`job "${definition.name}" acts for a person: pass actor`)
  }

  if (definition.kind === 'system' && options.actor) {
    throw new Error(
      `job "${definition.name}" is a system job: it takes no actor`,
    )
  }

  const envelope: Envelope = {
    actor: options.actor ?? null,
    payload: jsonSchema.parse(definition.payload.parse(payload)),
  }

  const boss = await senderQueue()

  const sendOptions: SendOptions = {
    singletonKey: options.singletonKey,
    startAfter: options.startAfter,
    heartbeatSeconds: JOB_HEARTBEAT_SECONDS,
  }

  const client = options.client

  if (client) {
    sendOptions.db = {
      executeSql: (text: string, values?: unknown[]) =>
        client.query(text, values),
    }
  }

  const id = await boss.send(definition.name, envelope, sendOptions)

  // A worker that only runs when needed starts now rather than on its next
  // look at the queue.
  if (id) globalThis.__sheetbaseWakeWorker?.()

  return id
}

export async function cancelJob<P>(
  definition: JobDefinition<P>,
  jobId: string,
): Promise<void> {
  const boss = await senderQueue()
  await boss.cancel(definition.name, jobId)
}

export interface WorkerStatus {
  running: boolean
  lastSeenAt: string | null
}

/** Whether a worker is running: not stopped, and heard from within three heartbeats. */
export async function workerStatus(): Promise<WorkerStatus> {
  const boss = await senderQueue()

  const workers = (await boss.getInstances()).filter(
    (instance) => instance.name === WORKER_INSTANCE_NAME,
  )

  if (!workers.length) return { running: false, lastSeenAt: null }

  const latest = Math.max(
    ...workers.map((instance) => new Date(instance.heartbeatOn).getTime()),
  )

  return {
    running: workers.some((instance) => instance.live),
    lastSeenAt: new Date(latest).toISOString(),
  }
}

export interface QueueBacklog {
  /** Waiting jobs whose start time has come. */
  due: number
  /** Jobs some worker is running now. */
  active: number
}

/**
 * How much work the named queues hold right now, for starting and stopping a
 * worker. Only queues this release runs count: a queue left by a job that no
 * longer exists would otherwise keep a worker awake for nothing.
 */
export async function queueBacklog(
  names: readonly string[],
): Promise<QueueBacklog> {
  const { rows } = await getPool(env.DATABASE_URL).query<{
    due: number
    active: number
  }>(
    `SELECT count(*) FILTER (WHERE state IN ('created', 'retry') AND start_after <= now())::int AS due,
            count(*) FILTER (WHERE state = 'active')::int AS active
       FROM ${JOB_QUEUE_SCHEMA}.job
      WHERE state IN ('created', 'retry', 'active') AND name = ANY($1)`,
    [names],
  )

  return rows.at(0) ?? { due: 0, active: 0 }
}

// Running: only the worker process (or a single-process install) runs jobs.

async function inTransaction<T>(
  setup: (client: PoolClient) => Promise<void>,
  work: (client: JobClient) => Promise<T>,
): Promise<T> {
  const client = await getPool(env.DATABASE_URL).connect()

  try {
    await client.query('BEGIN')
    await setup(client)
    const result = await work(client)
    await client.query('COMMIT')

    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

export function createJobContext(
  job: Pick<Job, 'id' | 'retryCount' | 'signal'>,
  actor: JobActor | null,
): JobContext {
  return {
    jobId: job.id,
    retryCount: job.retryCount,
    signal: job.signal,
    actor,
    asActor: (work) => {
      if (!actor) {
        return Promise.reject(
          new Error('this job has no person to act for; use asSystem'),
        )
      }

      return inTransaction(async (client) => {
        await client.query('SET LOCAL ROLE authenticated')
        await client.query(
          `SELECT set_config('request.jwt.claims', $1, true)`,
          [
            JSON.stringify({
              role: 'authenticated',
              sub: actor.userId,
              workspace_id: actor.workspaceId,
            }),
          ],
        )
      }, work)
    },
    asSystem: (work) => inTransaction(async () => {}, work),
  }
}

export async function runJob(
  job: CataloguedJob,
  claimed: Pick<Job, 'id' | 'retryCount' | 'signal' | 'data'>,
): Promise<void> {
  const envelope = envelopeSchema.parse(claimed.data)

  if (job.kind === 'person' && !envelope.actor) {
    throw new Error(`job "${job.name}" arrived with no person to act for`)
  }

  const startedAt = Date.now()

  try {
    await job.runStored(
      envelope.payload,
      createJobContext(claimed, envelope.actor),
    )
    logger.info('job finished', {
      job: job.name,
      jobId: claimed.id,
      durationMs: Date.now() - startedAt,
    })
  } catch (error) {
    logger.warn('job failed', {
      job: job.name,
      jobId: claimed.id,
      retryCount: claimed.retryCount,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}

let runner: PgBoss | null = null
let runnerStarting: Promise<void> | null = null
let runnerDefinitions: readonly CataloguedJob[] = []
let runnerConsumes = true

export interface JobRunnerOptions {
  /**
   * false: keep the queues and schedules (timed jobs are queued when due)
   * but run nothing here. A web server whose worker only starts when there
   * is work runs this way.
   */
  consume?: boolean
}

function workerPoolMax(): number {
  const parsed = Number(process.env.JOB_WORKER_POOL_MAX)

  return Number.isInteger(parsed) && parsed > 0 ? parsed : 4
}

async function startRunnerWith(
  definitions: readonly CataloguedJob[],
  consume: boolean,
): Promise<void> {
  const boss = new PgBoss({
    ...baseOptions(),
    max: consume ? workerPoolMax() : 2,
    application_name: consume
      ? 'sheetbase-jobs-worker'
      : 'sheetbase-jobs-schedule',
    supervise: true,
    schedule: true,
    // Diagnostics counts registered instances as running workers.
    registerInstance: consume,
    instanceName: WORKER_INSTANCE_NAME,
  })

  boss.on('error', (error: Error) => {
    logger.warn('job worker error', { error: error.message })
  })

  await boss.start({ attempts: 5 })

  // Set before the queues, so stopJobRunner() can always reach this instance.
  runner = boss

  // Each queue is set up on its own: one that can't be set up must not stop
  // the others.
  const results = await Promise.allSettled(
    definitions.map((definition) => registerJob(boss, definition, consume)),
  )

  // A schedule outlives its job: drop those this release no longer has, or
  // their timed jobs keep being queued with nothing to run them.
  const names = new Set(definitions.map((definition) => definition.name))

  const stale = (await boss.getSchedules()).filter(
    (schedule) => !names.has(schedule.name),
  )

  await Promise.all(
    stale.map((schedule) => boss.unschedule(schedule.name, schedule.key)),
  )

  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      logger.error('job could not be set up', {
        job: definitions[index]?.name,
        error:
          result.reason instanceof Error
            ? result.reason.message
            : String(result.reason),
      })
    }
  })
}

async function registerJob(
  boss: PgBoss,
  definition: CataloguedJob,
  consume: boolean,
): Promise<void> {
  const settings = {
    retryLimit: definition.retryLimit ?? 2,
    retryDelay: definition.retryDelaySeconds ?? 30,
    retryBackoff: definition.retryBackoff ?? true,
    expireInSeconds: definition.expireInSeconds ?? 15 * 60,
  }

  const policy = definition.policy ?? 'standard'
  const existing = await boss.getQueue(definition.name)

  if (existing) {
    // A queue's policy is fixed when it is made; the rest can change.
    await boss.updateQueue(definition.name, settings)

    if (existing.policy !== policy) {
      logger.warn('job queue keeps its first policy', {
        job: definition.name,
        policy: existing.policy ?? 'standard',
        wanted: policy,
      })
    }
  } else {
    await boss.createQueue(definition.name, { ...settings, policy })
  }

  if (consume)
    await boss.work(
      definition.name,
      {
        pollingIntervalSeconds: POLLING_INTERVAL_SECONDS,
        localConcurrency: definition.concurrency ?? 1,
      },
      // pg-boss hands over one job at a time (batch size 1) unless asked.
      async (jobs: Job<object>[]) => {
        await Promise.all(jobs.map((job) => runJob(definition, job)))
      },
    )

  if (definition.schedule) {
    // A schedule fires once per slot however many workers run, and a slot
    // missed while the worker was down or paused runs once on its return.
    await boss.schedule(
      definition.name,
      definition.schedule.cron,
      { actor: null, payload: {} },
      {
        tz: definition.schedule.tz ?? 'UTC',
        missed: 'once',
        heartbeatSeconds: JOB_HEARTBEAT_SECONDS,
      },
    )
  } else {
    await boss.unschedule(definition.name)
  }
}

/** Starts claiming and running jobs in this process. Safe to call twice. */
export function startJobRunner(
  definitions: readonly CataloguedJob[],
  options: JobRunnerOptions = {},
): Promise<void> {
  runnerDefinitions = definitions
  runnerConsumes = options.consume ?? true

  if (runner) return Promise.resolve()

  runnerStarting ??= startRunnerWith(definitions, runnerConsumes)
    .catch((error) => {
      logger.error('job worker could not start', {
        error: error instanceof Error ? error.message : String(error),
      })
    })
    .finally(() => {
      runnerStarting = null
    })

  return runnerStarting
}

/**
 * Stops claiming jobs; running ones finish first (up to 30 s). Used on
 * shutdown, and while an idle install pauses so its host can sleep.
 */
export async function stopJobRunner(): Promise<void> {
  if (runnerStarting) await runnerStarting
  const boss = runner
  runner = null

  if (boss) await boss.stop({ graceful: true, timeout: 30_000 })
}

export function resumeJobRunner(): Promise<void> {
  return startJobRunner(runnerDefinitions, { consume: runnerConsumes })
}
