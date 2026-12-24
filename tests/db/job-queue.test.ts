import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { Client } from 'pg'
import { z } from 'zod'

import { applyJobQueueSchema } from '../../scripts/lib/job-queue-schema.mjs'
import { prepareTestDatabase, testDatabaseName } from './helpers'

// The queue reads its login from the app's settings: point it at this test's
// database, with the app's own role, as a deployed worker would connect.
const appUrl = (() => {
  const url = new URL(process.env.DATABASE_URL ?? '')
  url.pathname = `/${testDatabaseName()}`

  return url.toString()
})()

vi.mock('#/env.server', () => ({ env: { DATABASE_URL: appUrl } }))

const { catalogued, defineJob } = await import('#/lib/jobs/define')

const { queueBacklog, sendJob, startJobRunner, stopJobRunner, workerStatus } =
  await import('#/lib/jobs/queue.server')

let migrator: Client
let app: Client

const systemJob = defineJob({
  name: 'test-system-note',
  kind: 'system',
  payload: z.object({ note: z.string() }),
  retryDelaySeconds: 1,
  run: async ({ note }, context) => {
    await context.asSystem(async (client) => {
      await client.query(
        'INSERT INTO public.job_queue_test_runs (job_id, note, who) VALUES ($1, $2, current_user)',
        [context.jobId, note],
      )
    })
  },
})

const personJob = defineJob({
  name: 'test-person-note',
  kind: 'person',
  payload: z.object({ note: z.string() }),
  run: async ({ note }, context) => {
    await context.asActor(async (client) => {
      await client.query(
        `INSERT INTO public.job_queue_test_runs (job_id, note, who, sub, workspace)
         VALUES ($1, $2, current_user,
                 current_setting('request.jwt.claims')::json->>'sub',
                 current_setting('request.jwt.claims')::json->>'workspace_id')`,
        [context.jobId, note],
      )
    })
  },
})

// Shaped like the lake refresh: one waiting per key (the workspace).
const perKeyJob = defineJob({
  name: 'test-per-key',
  kind: 'system',
  payload: z.object({}),
  policy: 'stately',
  run: async () => {},
})

const testJobs = [
  catalogued(systemJob),
  catalogued(personJob),
  catalogued(perKeyJob),
]

beforeAll(async () => {
  ;({ migrator } = await prepareTestDatabase())
  await migrator.query(
    `CREATE TABLE public.job_queue_test_runs (
       job_id text NOT NULL, note text NOT NULL, who text NOT NULL,
       sub text, workspace text)`,
  )
  await migrator.query(
    'GRANT INSERT, SELECT ON public.job_queue_test_runs TO PUBLIC',
  )
  // Row security normally decides what a person may write; this table is
  // the test's own, so let the person role reach it.
  await migrator.query('GRANT USAGE ON SCHEMA public TO authenticated')
  app = new Client({ connectionString: appUrl })
  await app.connect()
  await startJobRunner(testJobs)
})

afterAll(async () => {
  await stopJobRunner()
  await app.end()
  await migrator.end()
})

async function runsFor(note: string) {
  const { rows } = await migrator.query<{
    job_id: string
    who: string
    sub: string | null
    workspace: string | null
  }>('SELECT * FROM public.job_queue_test_runs WHERE note = $1', [note])

  return rows
}

async function waitForRuns(note: string, count: number) {
  await expect
    .poll(async () => (await runsFor(note)).length, { timeout: 20_000 })
    .toBe(count)
}

it('installs the queue tables in migrations and can do it again', async () => {
  const version = await applyJobQueueSchema(migrator)

  expect(version).toBeGreaterThan(0)

  const { rows } = await migrator.query<{ owner: string }>(
    `SELECT pg_get_userbyid(nspowner) AS owner FROM pg_namespace WHERE nspname = 'pgboss'`,
  )

  expect(rows[0]?.owner).toBe('migrator')
})

it('runs a system job once, with the app’s own login', async () => {
  const note = randomUUID()
  const id = await sendJob(systemJob, { note })

  await waitForRuns(note, 1)
  const [run] = await runsFor(note)

  if (!run) throw new Error('no run recorded')

  expect(run.job_id).toBe(id)
  expect(run.who).not.toBe('authenticated')

  // A later poll must not pick the finished job up again.
  await new Promise((done) => setTimeout(done, 4_000))
  expect(await runsFor(note)).toHaveLength(1)
})

it('runs a person’s job as that person, so their permissions and audit apply', async () => {
  const note = randomUUID()
  const actor = { userId: randomUUID(), workspaceId: randomUUID() }

  await sendJob(personJob, { note }, { actor })
  await waitForRuns(note, 1)

  expect(await runsFor(note)).toEqual([
    expect.objectContaining({
      who: 'authenticated',
      sub: actor.userId,
      workspace: actor.workspaceId,
    }),
  ])
})

it('only queues a job when the save that asked for it commits', async () => {
  const kept = randomUUID()
  const dropped = randomUUID()

  await app.query('BEGIN')
  await sendJob(systemJob, { note: dropped }, { client: app })
  await app.query('ROLLBACK')

  await app.query('BEGIN')
  await sendJob(systemJob, { note: kept }, { client: app })
  await app.query('COMMIT')

  await waitForRuns(kept, 1)
  expect(await runsFor(dropped)).toHaveLength(0)
})

it('refuses a person’s job with nobody to act for, and a system job with someone', async () => {
  await expect(sendJob(personJob, { note: 'x' })).rejects.toThrow(/actor/)
  await expect(
    sendJob(
      systemJob,
      { note: 'x' },
      { actor: { userId: randomUUID(), workspaceId: randomUUID() } },
    ),
  ).rejects.toThrow(/system job/)
})

it('shows the worker as running while it runs, and not once it stops', async () => {
  await expect.poll(async () => (await workerStatus()).running).toBe(true)

  await stopJobRunner()
  expect((await workerStatus()).running).toBe(false)
})

it('keeps a job queued while the worker is stopped and runs it once on restart', async () => {
  const note = randomUUID()
  await sendJob(systemJob, { note })

  await new Promise((done) => setTimeout(done, 3_000))
  expect(await runsFor(note)).toHaveLength(0)

  // What starts a worker that only runs when needed: due work, counted only
  // in the queues this release runs.
  expect((await queueBacklog([systemJob.name])).due).toBeGreaterThan(0)
  expect(await queueBacklog(['test-no-such-job'])).toEqual({
    due: 0,
    active: 0,
  })

  // The queues exist now, so this start takes the path a restarted worker
  // takes: its settings are updated, not created.
  await startJobRunner(testJobs)
  await waitForRuns(note, 1)
  await expect.poll(async () => (await workerStatus()).running).toBe(true)

  await new Promise((done) => setTimeout(done, 3_000))
  expect(await runsFor(note)).toHaveLength(1)
})

it('keeps one job waiting per key for a one-at-a-time queue', async () => {
  const later = new Date(Date.now() + 60 * 60 * 1000)
  const first = randomUUID()
  const second = randomUUID()

  expect(
    await sendJob(perKeyJob, {}, { singletonKey: first, startAfter: later }),
  ).not.toBeNull()
  expect(
    await sendJob(perKeyJob, {}, { singletonKey: first, startAfter: later }),
  ).toBeNull()
  expect(
    await sendJob(perKeyJob, {}, { singletonKey: second, startAfter: later }),
  ).not.toBeNull()
})

it('drops the schedule of a timed job this release no longer has', async () => {
  const timedJob = defineJob({
    name: 'test-timed',
    kind: 'system',
    payload: z.object({}),
    schedule: { cron: '0 3 * * *' },
    run: async () => {},
  })

  const schedules = async () =>
    (
      await migrator.query<{ name: string }>(
        'SELECT name FROM pgboss.schedule ORDER BY name',
      )
    ).rows.map((row) => row.name)

  await stopJobRunner()
  await startJobRunner([...testJobs, catalogued(timedJob)])
  expect(await schedules()).toContain('test-timed')

  await stopJobRunner()
  await startJobRunner(testJobs)
  expect(await schedules()).not.toContain('test-timed')
})

it('keeps schedules but runs nothing when told not to run jobs', async () => {
  const note = randomUUID()

  await stopJobRunner()
  await startJobRunner(testJobs, { consume: false })
  await sendJob(systemJob, { note })

  await new Promise((done) => setTimeout(done, 3_000))
  expect(await runsFor(note)).toHaveLength(0)
  expect((await workerStatus()).running).toBe(false)

  await stopJobRunner()
  await startJobRunner(testJobs)
  await waitForRuns(note, 1)
})
