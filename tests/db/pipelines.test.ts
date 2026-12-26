import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { z } from 'zod'
import { handlePipelineWebhook } from '#/lib/pipeline-webhook.server'
import type { Client } from 'pg'
import { Client as PgClient } from 'pg'
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import {
  failStuckPipelineRun,
  releaseSettledRunArtefacts,
  resumePipelineRun,
  reproducePipelineRun,
  runPipelineExecution,
  tryPipelineDraft,
} from '#/lib/pipeline-execute.server'
import { verifyRunManifest } from '#/lib/pipeline-manifest.server'
import type { RunManifest } from '#/lib/pipeline-manifest.server'
import {
  claimPipelineJob,
  heartbeatPipelineJob,
  reapAbandonedJobs,
  runPipelineJobs,
} from '#/lib/pipeline-queue.server'
import type {
  PipelineWorkerDeps,
  QueueConnection,
} from '#/lib/pipeline-queue.server'
import {
  handlePipelineExecute,
  handlePipelineManifest,
  handlePipelineRunState,
} from '#/lib/pipeline-run-requests.server'
import type { PipelineExecuteDeps } from '#/lib/pipeline-execute.server'
import { pythonResultRowsSchema } from '#/lib/pipelines/python'
import {
  pipelineJsonObjectSchema,
  pipelineRunSchema,
} from '#/lib/pipelines/types'
import { sweepPipelines } from '#/lib/pipeline-scheduler.server'
import type {
  PipelineSchedulerDeps,
  SchedulerConnection,
} from '#/lib/pipeline-scheduler.server'
import {
  connectTestSandbox,
  prepareTestDatabase,
  setActorJwt,
  testDatabaseName,
} from './helpers'
import { publishPipelineVersion } from './support/publish-pipeline'

const signingKey = vi.hoisted(() => {
  const crypto = process.getBuiltinModule('node:crypto')
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519')
  process.env.PIPELINE_MANIFEST_SIGNING_KEY = privateKey
    .export({ type: 'pkcs8', format: 'pem' })
    .toString()

  return publicKey.export({ type: 'spki', format: 'pem' }).toString()
})

const WS = '0e010000-0000-4000-8000-000000000101'
const OWNER = 'pipeline-owner-a'
const MEMBER = 'pipeline-member-a'
const VIEWER = 'pipeline-viewer-a'

let migrator: Client
let closeMigrator: (() => Promise<void>) | undefined
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

let schemaVersionId = ''
let inputDatasetVersionId = ''
let pipelineDefinitionId = ''
let pipelineVersionId = ''

function superuserTestUrl(): string {
  const url = new URL(process.env.DATABASE_URL!)
  url.pathname = `/${testDatabaseName()}`

  return url.toString()
}

async function actor(userId: string, workspaceId: string): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await setActorJwt(client, userId, workspaceId)

  return client
}

const RPC_ARG_TYPES = {
  create_pipeline_definition: ['uuid', 'text', 'text', 'text'],
  save_pipeline_parameter_set: ['uuid', 'text', 'text', 'jsonb', 'text'],
  delete_pipeline_parameter_set: ['uuid', 'uuid'],
  update_pipeline_definition: ['uuid', 'uuid', 'text', 'text', 'text'],
  create_pipeline_definition_version: ['uuid', 'uuid', 'jsonb'],
  update_pipeline_definition_version_draft: ['uuid', 'uuid', 'bigint', 'jsonb'],
  retire_pipeline_definition_version: ['uuid', 'uuid'],
  run_pipeline: ['text', 'jsonb', 'jsonb'],
  run_pipeline_version: ['uuid', 'jsonb', 'jsonb'],
  retry_pipeline_run: ['uuid'],
  start_pipeline_run: [
    'uuid',
    'uuid',
    'text',
    'jsonb',
    'jsonb',
    'uuid',
    'text',
    'uuid',
  ],
  complete_pipeline_run: ['uuid', 'uuid', 'jsonb'],
  fail_pipeline_run: ['uuid', 'uuid', 'text', 'text'],
  append_pipeline_run_log: ['uuid', 'uuid', 'text', 'text', 'text', 'jsonb'],
  cancel_pipeline_run: ['uuid', 'uuid'],
  create_pipeline_schedule: ['uuid', 'uuid', 'text', 'jsonb', 'boolean'],
  update_pipeline_schedule: ['uuid', 'uuid', 'text', 'jsonb', 'boolean'],
  create_dataset_schema_definition: ['uuid', 'text', 'text', 'text', 'jsonb'],
  publish_dataset_schema_version: ['uuid'],
  commit_dataset_row_batch: ['uuid', 'bigint', 'jsonb', 'text'],
  snapshot_dataset: ['uuid', 'bigint', 'text'],
}

const idResultSchema = z.object({ id: z.string() })

const runResultSchema = pipelineRunSchema.pick({
  id: true,
  status: true,
  trigger_kind: true,
  definition_version_id: true,
  attempt: true,
  retry_of_run_id: true,
  input_digest: true,
  parameters: true,
  input_versions: true,
  actor_user_id: true,
  error_code: true,
})

const scheduleResultSchema = z.object({
  id: z.string(),
  next_run_at: z.union([z.string(), z.date()]).nullable(),
  spec: pipelineJsonObjectSchema,
})

const rpcResultSchemas = {
  create_pipeline_definition: idResultSchema,
  update_pipeline_definition: z.void(),
  create_pipeline_definition_version: idResultSchema,
  update_pipeline_definition_version_draft: z.void(),
  retire_pipeline_definition_version: z.void(),
  run_pipeline: runResultSchema,
  run_pipeline_version: runResultSchema,
  retry_pipeline_run: runResultSchema,
  start_pipeline_run: runResultSchema,
  complete_pipeline_run: z.void(),
  fail_pipeline_run: z.void(),
  append_pipeline_run_log: z.void(),
  cancel_pipeline_run: runResultSchema,
  save_pipeline_parameter_set: z.object({ id: z.string(), key: z.string() }),
  delete_pipeline_parameter_set: z.void(),
  create_pipeline_schedule: scheduleResultSchema,
  update_pipeline_schedule: scheduleResultSchema,
  create_dataset_schema_definition: z.object({
    schema_definition_id: z.string(),
    schema_version_id: z.string(),
  }),
  publish_dataset_schema_version: z.void(),
  commit_dataset_row_batch: z.void(),
  snapshot_dataset: idResultSchema,
} satisfies Record<keyof typeof RPC_ARG_TYPES, z.ZodType>

type RpcResults = {
  [Name in keyof typeof rpcResultSchemas]: z.output<
    (typeof rpcResultSchemas)[Name]
  >
}

function rpc<Name extends keyof typeof RPC_ARG_TYPES>(
  client: Client,
  name: Name,
  args: z.input<typeof pipelineJsonObjectSchema>,
): Promise<RpcResults[Name]>
async function rpc(
  client: Client,
  name: keyof typeof RPC_ARG_TYPES,
  args: z.input<typeof pipelineJsonObjectSchema>,
): Promise<RpcResults[keyof RpcResults]> {
  const types = RPC_ARG_TYPES[name]
  const raw = Object.values(args)

  const values = raw.map((value, index) =>
    value !== null && types[index] === 'jsonb' ? JSON.stringify(value) : value,
  )

  while (values.length < types.length) {
    values.push(null)
  }

  const placeholders = types
    .map((type, index) => `$${index + 1}::${type}`)
    .join(',')

  const { rows } = await client.query(
    `select * from api.${name}(${placeholders})`,
    values,
  )

  const row = rows[0]
  const schema = rpcResultSchemas[name]

  const valuesInRow = Object.values(row ?? {})

  const wrapped =
    valuesInRow.length === 1
      ? pipelineJsonObjectSchema.safeParse(valuesInRow[0])
      : undefined

  return schema.parse(
    schema instanceof z.ZodVoid
      ? undefined
      : wrapped?.success
        ? wrapped.data
        : row,
  )
}

function execConnection(conn: Client): PipelineExecuteDeps['connect'] {
  return async () => ({
    query: async (text, values = []) => conn.query(text, values),
    begin: () => conn.query('BEGIN').then(() => undefined),
    commit: () => conn.query('COMMIT').then(() => undefined),
    rollback: () => conn.query('ROLLBACK').then(() => undefined),
    end: () => Promise.resolve(),
  })
}

async function makeExecDeps(actorId: string): Promise<{
  deps: PipelineExecuteDeps
  close: () => Promise<void>
}> {
  const conn = new PgClient({ connectionString: superuserTestUrl() })
  await conn.connect()

  return {
    deps: {
      getSession: async () => ({ user: { id: actorId } }),
      connect: execConnection(conn),
      sandbox: connectTestSandbox,
    },
    close: async () => conn.end(),
  }
}

function workerDeps(workerId: string): PipelineWorkerDeps {
  const execDeps = async (actorId: string) => {
    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()

    return {
      conn,
      deps: {
        getSession: async () => ({ user: { id: actorId } }),
        connect: async () => ({
          ...(await execConnection(conn)()),
          end: async () => conn.end(),
        }),
        sandbox: connectTestSandbox,
      } satisfies PipelineExecuteDeps,
    }
  }

  return {
    workerId,
    busyDelaySeconds: 0,
    connect: async (): Promise<QueueConnection> => {
      const conn = new PgClient({ connectionString: superuserTestUrl() })
      await conn.connect()

      return {
        query: (text, values) => conn.query(text, values),
        end: () => conn.end(),
      }
    },
    execute: async (actorId, runId) =>
      runPipelineExecution(actorId, runId, (await execDeps(actorId)).deps),
    resume: async (actorId, runId, answer) =>
      resumePipelineRun(actorId, runId, answer, (await execDeps(actorId)).deps),
    failRun: async (runId, code, message) =>
      failStuckPipelineRun(
        (await execDeps('system')).deps,
        runId,
        code,
        message,
      ),
  }
}

async function processQueue(workerId = 'test-worker'): Promise<number> {
  return runPipelineJobs(workerDeps(workerId), { concurrency: 2 })
}

async function startQueuedRun(factor: number): Promise<string> {
  const owner = await actor(OWNER, WS)

  const run = await rpc(owner, 'start_pipeline_run', {
    p_workspace_id: WS,
    p_definition_version_id: pipelineVersionId,
    p_trigger_kind: 'manual',
    p_parameters: { factor },
    p_input_versions: { measurements: inputDatasetVersionId },
  })

  return run.id
}

async function crashWorker(runId: string): Promise<void> {
  await migrator.query(
    `update api.pipeline_runs set started_at = now() - interval '1000 seconds' where id = $1`,
    [runId],
  )
  await migrator.query(
    `update internal.pipeline_run_jobs
        set state = 'claimed', claimed_by = 'crashed-worker', attempts = 1,
            claimed_at = now() - interval '20 minutes',
            lease_expires_at = now() - interval '10 minutes'
      where run_id = $1 and state in ('queued', 'claimed')`,
    [runId],
  )
}

async function jobFor(runId: string) {
  const { rows } = await migrator.query(
    `select * from internal.pipeline_run_jobs where run_id = $1 order by enqueued_at desc limit 1`,
    [runId],
  )

  return rows[0]
}

async function runStatus(runId: string): Promise<string> {
  const { rows } = await migrator.query(
    'select status from api.pipeline_runs where id = $1',
    [runId],
  )

  return rows[0].status
}

function schedulerConnection(conn: Client): SchedulerConnection {
  return {
    query: async (text, values = []) => conn.query(text, values),
    begin: () => conn.query('BEGIN').then(() => undefined),
    commit: () => conn.query('COMMIT').then(() => undefined),
    rollback: () => conn.query('ROLLBACK').then(() => undefined),
    end: () => Promise.resolve(),
  }
}

async function createPublishedSchema(owner: Client): Promise<string> {
  const definition = await rpc(owner, 'create_dataset_schema_definition', {
    p_workspace_id: WS,
    p_key: 'pipeline_measurement',
    p_name: 'Pipeline measurement',
    p_description: null,
    p_fields: [
      { key: 'batch', label: 'Batch', logicalType: 'text', nullable: false },
      { key: 'value', label: 'Value', logicalType: 'decimal', nullable: false },
      {
        key: 'scaled',
        label: 'Scaled',
        logicalType: 'decimal',
        nullable: true,
      },
    ],
  })

  await rpc(owner, 'publish_dataset_schema_version', {
    p_schema_version_id: definition.schema_version_id,
  })

  return definition.schema_version_id
}

async function createInputDatasetVersion(
  owner: Client,
  schemaVersion: string,
  idempotencyKey = 'pipeline-test-input-1',
  rowIds = [
    '11111111-1111-4111-8111-111111111111',
    '22222222-2222-4222-8222-222222222222',
    '33333333-3333-4333-8333-333333333333',
  ],
): Promise<{ datasetId: string; versionId: string }> {
  const created = await owner.query<{ id: string; revision: number }>(
    `insert into api.datasets(workspace_id, schema_version_id, name, created_by_user_id)
     values ($1, $2, $3, $4) returning id, revision`,
    [WS, schemaVersion, 'Raw measurements', OWNER],
  )

  const dataset = created.rows[0]

  const fields = await migrator.query<{ id: string; key: string }>(
    `select field_id as id, key from api.dataset_schema_version_fields
      where schema_version_id = $1 and lifecycle = 'active'`,
    [schemaVersion],
  )

  const fieldId = Object.fromEntries(fields.rows.map((f) => [f.key, f.id]))
  await rpc(owner, 'commit_dataset_row_batch', {
    p_dataset_id: dataset.id,
    p_expected_dataset_revision: 1,
    p_rows: [
      {
        operation: 'create',
        rowId: rowIds[0],
        values: { [fieldId.batch]: 'A', [fieldId.value]: 2 },
      },
      {
        operation: 'create',
        rowId: rowIds[1],
        values: { [fieldId.batch]: 'A', [fieldId.value]: 4 },
      },
      {
        operation: 'create',
        rowId: rowIds[2],
        values: { [fieldId.batch]: 'B', [fieldId.value]: 8 },
      },
    ],
    p_idempotency_key: idempotencyKey,
  })

  const snapshot = await rpc(owner, 'snapshot_dataset', {
    p_dataset_id: dataset.id,
    p_expected_dataset_revision: 2,
    p_label: 'raw input',
  })

  return { datasetId: dataset.id, versionId: snapshot.id }
}

function pipelineConfig(
  statement: string,
): z.input<typeof pipelineJsonObjectSchema> {
  return {
    configVersion: 2,
    mode: 'standard',
    description: 'scale measurement values',
    parameters: [
      { name: 'factor', type: 'decimal', required: true },
      { name: 'note', type: 'text', required: false, default: 'scaled' },
    ],
    inputs: [{ name: 'measurements', required: true }],
    steps: [{ name: 'analysis', kind: 'sql', statement: statement }],
    output: {
      mode: 'create',
      schemaVersionId,
      datasetName: 'Scaled measurements',
      datasetLabel: 'pipeline output',
      fieldMapping: null,
    },
  }
}

beforeAll(async () => {
  const prepared = await prepareTestDatabase()
  migrator = prepared.migrator
  closeMigrator = () => prepared.migrator.end()
  asRole = prepared.asRole

  await migrator.query(
    `insert into api.workspaces(id, slug, name) values($1, 'pipeline-ws', 'Pipeline WS')`,
    [WS],
  )
  await migrator.query(
    `insert into internal."user"(id, name, email) values
       ($1, 'Owner', 'owner@pipeline.test'),
       ($2, 'Member', 'member@pipeline.test'),
       ($3, 'Viewer', 'viewer@pipeline.test')`,
    [OWNER, MEMBER, VIEWER],
  )
  await migrator.query(
    `insert into api.workspace_memberships(workspace_id, user_id, role) values
       ($1, $2, 'owner'),
       ($1, $3, 'member'),
       ($1, $4, 'viewer')`,
    [WS, OWNER, MEMBER, VIEWER],
  )

  const owner = await actor(OWNER, WS)
  schemaVersionId = await createPublishedSchema(owner)
  const input = await createInputDatasetVersion(owner, schemaVersionId)
  inputDatasetVersionId = input.versionId

  const definition = await rpc(owner, 'create_pipeline_definition', {
    p_workspace_id: WS,
    p_key: 'scale_values',
    p_name: 'Scale values',
  })

  pipelineDefinitionId = definition.id

  const version = await rpc(owner, 'create_pipeline_definition_version', {
    p_workspace_id: WS,
    p_definition_id: definition.id,
    p_configuration: pipelineConfig(
      'SELECT batch, value, value * {{factor}} AS scaled FROM measurements',
    ),
  })

  pipelineVersionId = version.id
  await publishPipelineVersion(owner, WS, version.id)
})

afterAll(async () => {
  for (const client of clients) await client.end().catch(() => {})
  await closeMigrator?.()
})

describe('Pipeline Definition lifecycle', () => {
  it('requires pipelines.manage to create definitions', async () => {
    const member = await actor(MEMBER, WS)
    await expect(
      rpc(member, 'create_pipeline_definition', {
        p_workspace_id: WS,
        p_key: 'denied',
        p_name: 'Denied',
      }),
    ).rejects.toMatchObject({ code: '42501' })
    const viewer = await actor(VIEWER, WS)
    await expect(
      rpc(viewer, 'create_pipeline_definition', {
        p_workspace_id: WS,
        p_key: 'denied2',
        p_name: 'Denied',
      }),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('rejects an invalid configuration at the version boundary', async () => {
    const owner = await actor(OWNER, WS)
    await expect(
      rpc(owner, 'create_pipeline_definition_version', {
        p_workspace_id: WS,
        p_definition_id: pipelineDefinitionId,
        p_configuration: {
          configVersion: 2,
          mode: 'standard',
          inputs: [{ name: 'measurements', required: true }],
          steps: [{ name: 'analysis', kind: 'javascript', statement: 'x' }],
          output: {
            mode: 'create',
            schemaVersionId,
            datasetName: 'Bad',
            datasetLabel: 'x',
          },
        },
      }),
    ).rejects.toMatchObject({ code: 'SB070' })
  })

  it('starts a run by pipeline key on the latest published version, queued for a worker', async () => {
    const owner = await actor(OWNER, WS)

    const run = await rpc(owner, 'run_pipeline', {
      p_pipeline_key: 'scale_values',
      p_parameters: { factor: 11 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    expect(run.status).toBe('running')
    expect(run.trigger_kind).toBe('manual')
    expect(run.definition_version_id).toBe(pipelineVersionId)

    const { rows } = await migrator.query(
      `select state from internal.pipeline_run_jobs where run_id = $1`,
      [run.id],
    )

    expect(rows).toHaveLength(1)
    await expect(
      rpc(owner, 'run_pipeline', {
        p_pipeline_key: 'no_such_pipeline',
        p_parameters: {},
        p_input_versions: {},
      }),
    ).rejects.toThrow(/pipeline not found/)

    await migrator.query(
      `update api.pipeline_runs set status = 'failed', error_code = 'test', error_message = 'test', finished_at = now() where id = $1`,
      [run.id],
    )
    await migrator.query(
      `delete from internal.pipeline_run_jobs where run_id = $1`,
      [run.id],
    )
  })

  it('refuses to run an unpublished version', async () => {
    const owner = await actor(OWNER, WS)

    const draft = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: pipelineDefinitionId,
      p_configuration: pipelineConfig('SELECT 1 AS x'),
    })

    await expect(
      rpc(owner, 'start_pipeline_run', {
        p_workspace_id: WS,
        p_definition_version_id: draft.id,
        p_trigger_kind: 'manual',
        p_input_versions: { measurements: inputDatasetVersionId },
      }),
    ).rejects.toMatchObject({ code: 'SB072' })
  })

  it('runs one exact published version, and refuses a draft', async () => {
    const owner = await actor(OWNER, WS)

    const run = await rpc(owner, 'run_pipeline_version', {
      p_version_id: pipelineVersionId,
      p_parameters: { factor: 12 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    expect(run.status).toBe('running')
    expect(run.trigger_kind).toBe('manual')
    expect(run.definition_version_id).toBe(pipelineVersionId)

    const { rows } = await migrator.query(
      `select state from internal.pipeline_run_jobs where run_id = $1`,
      [run.id],
    )

    expect(rows).toHaveLength(1)

    const draft = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: pipelineDefinitionId,
      p_configuration: pipelineConfig('SELECT 2 AS x'),
    })

    await expect(
      rpc(owner, 'run_pipeline_version', {
        p_version_id: draft.id,
        p_parameters: {},
        p_input_versions: { measurements: inputDatasetVersionId },
      }),
    ).rejects.toMatchObject({ code: 'SB072' })
    await migrator.query(
      `update api.pipeline_runs set status = 'failed', error_code = 'test', error_message = 'test', finished_at = now() where id = $1`,
      [run.id],
    )
    await migrator.query(
      `delete from internal.pipeline_run_jobs where run_id = $1`,
      [run.id],
    )
  })

  it('retries a failed run on the same version and inputs, and only a finished one', async () => {
    const owner = await actor(OWNER, WS)

    const first = await rpc(owner, 'run_pipeline_version', {
      p_version_id: pipelineVersionId,
      p_parameters: { factor: 13 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    await expect(
      rpc(owner, 'retry_pipeline_run', { p_run_id: first.id }),
    ).rejects.toMatchObject({ code: 'SB034' })
    await migrator.query(
      `update api.pipeline_runs set status = 'failed', error_code = 'test', error_message = 'test', finished_at = now() where id = $1`,
      [first.id],
    )
    await migrator.query(
      `delete from internal.pipeline_run_jobs where run_id = $1`,
      [first.id],
    )

    const retry = await rpc(owner, 'retry_pipeline_run', { p_run_id: first.id })

    expect(retry.status).toBe('running')
    expect(retry.retry_of_run_id).toBe(first.id)
    expect(retry.attempt).toBe(2)
    expect(retry.definition_version_id).toBe(pipelineVersionId)
    expect(retry.parameters).toEqual({ factor: 13 })
    expect(retry.input_versions).toEqual({
      measurements: inputDatasetVersionId,
    })
    await migrator.query(
      `update api.pipeline_runs set status = 'failed', error_code = 'test', error_message = 'test', finished_at = now() where id = $1`,
      [retry.id],
    )
    await migrator.query(
      `delete from internal.pipeline_run_jobs where run_id = $1`,
      [retry.id],
    )
    await expect(
      rpc(owner, 'retry_pipeline_run', {
        p_run_id: '00000000-0000-4000-8000-00000000dead',
      }),
    ).rejects.toThrow(/pipeline run not found/)
    const viewer = await actor(VIEWER, WS)
    await expect(
      rpc(viewer, 'retry_pipeline_run', { p_run_id: retry.id }),
    ).rejects.toMatchObject({ code: '42501' })
  })
})

describe('Pipeline execution (AUTO-02)', () => {
  it('runs a published version end-to-end and produces a canonical Dataset Version', async () => {
    const owner = await actor(OWNER, WS)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 10, note: 'tenfold' },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    expect(run.status).toBe('running')

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()

    expect(report, JSON.stringify(report)).toMatchObject({ ok: true })
    expect(report.run?.status).toBe('succeeded')
    expect(report.run?.result).toMatchObject({
      rowCount: 3,
      outputDatasetId: expect.any(String),
      outputDatasetVersionId: expect.any(String),
    })

    const { rows } = await migrator.query(
      `select dvv.numeric_value, dvv.row_id
         from api.dataset_version_values dvv
        where dvv.dataset_version_id = $1
          and dvv.field_id in (select field_id from api.dataset_schema_version_fields f
                                where f.schema_version_id = $2 and f.key = 'scaled')
        order by dvv.row_id`,
      [report.run!.result.outputDatasetVersionId, schemaVersionId],
    )

    expect(
      rows.map((r) => Number(r.numeric_value)).sort((a, b) => a - b),
    ).toEqual([20, 40, 80])
  })

  /** Publishes a pipeline of these steps on the shared input and runs it. */
  async function runSteps(
    key: string,
    configuration: z.input<typeof pipelineJsonObjectSchema>,
    inputVersions: Record<string, string> = {
      measurements: inputDatasetVersionId,
    },
  ) {
    const owner = await actor(OWNER, WS)

    const definition = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: key,
      p_name: key,
    })

    const version = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: definition.id,
      p_configuration: {
        ...pipelineConfig(''),
        parameters: [],
        ...configuration,
      },
    })

    await publishPipelineVersion(owner, WS, version.id)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: version.id,
      p_trigger_kind: 'manual',
      p_parameters: {},
      p_input_versions: inputVersions,
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()

    return report
  }

  it('lets a step read the columns of a step before it that found no rows', async () => {
    const report = await runSteps('no_rows_then_step', {
      steps: [
        {
          name: 'none',
          kind: 'sql',
          statement: 'SELECT batch, value FROM measurements WHERE value > 99',
        },
        {
          name: 'high',
          kind: 'sql',
          statement:
            'SELECT batch, avg(value) AS value FROM previous WHERE value > 5 GROUP BY batch',
        },
      ],
      output: { mode: 'none', datasetLabel: 'nothing kept' },
    })

    expect(report, JSON.stringify(report)).toMatchObject({ ok: true })
    expect(report.run?.result).toMatchObject({ rowCount: 0 })
  })

  it('starts with a filter, which reads the first input, and saves whole rows', async () => {
    const report = await runSteps('filter_first', {
      steps: [
        {
          name: 'high',
          kind: 'filter',
          form: {
            match: 'all',
            conditions: [{ column: 'value', op: 'gt', value: '3' }],
          },
          statement: 'SELECT * FROM previous WHERE "value" > 3',
        },
      ],
    })

    expect(report, JSON.stringify(report)).toMatchObject({ ok: true })

    const { rows } = await migrator.query<{ value: string }>(
      `select v.numeric_value as value
         from api.dataset_version_values v
         join api.dataset_schema_version_fields f
           on f.field_id = v.field_id and f.schema_version_id = $2
        where v.dataset_version_id = $1 and f.key = 'value'
        order by 1`,
      [report.run!.result.outputDatasetVersionId, schemaVersionId],
    )

    expect(rows.map((row) => Number(row.value))).toEqual([4, 8])
  })

  it('fills in the defaults of the parameters a start leaves out', async () => {
    const steps = [
      {
        name: 'high',
        kind: 'sql',
        statement: 'SELECT batch, value FROM previous WHERE value > {{limit}}',
      },
    ]

    const parameters = [
      { name: 'limit', type: 'decimal', required: false, default: 3 },
    ]

    const report = await runSteps('defaults_filled', {
      steps,
      parameters,
      output: { mode: 'none', datasetLabel: 'nothing kept' },
    })

    expect(report, JSON.stringify(report)).toMatchObject({ ok: true })
    expect(report.run?.result).toMatchObject({ rowCount: 2 })
  })

  it('says what is missing when the first step has nothing to read', async () => {
    const report = await runSteps(
      'nothing_to_read',
      {
        inputs: [],
        steps: [
          { name: 'first', kind: 'sql', statement: 'SELECT * FROM previous' },
        ],
        output: { mode: 'none', datasetLabel: 'nothing kept' },
      },
      {},
    )

    expect(report).toMatchObject({
      ok: false,
      errorCode: 'transform_failed',
      errorMessage: expect.stringContaining('Step first has nothing to read'),
    })
  })

  it('carries every kind of column from an input, through typed steps, into the output', async () => {
    // Anywhere east of UTC, a date read as local midnight is the day before.
    vi.stubEnv('TZ', 'Europe/London')
    const owner = await actor(OWNER, WS)

    const schema = await rpc(owner, 'create_dataset_schema_definition', {
      p_workspace_id: WS,
      p_key: 'every_column',
      p_name: 'Every column',
      p_description: null,
      p_fields: [
        'text',
        'integer',
        'decimal',
        'boolean',
        'date',
        'timestamp',
        'time',
        'duration',
        'well',
        'person',
      ].map((logicalType) => ({
        key: `a_${logicalType}`,
        label: logicalType,
        logicalType,
        nullable: true,
      })),
    })

    await rpc(owner, 'publish_dataset_schema_version', {
      p_schema_version_id: schema.schema_version_id,
    })

    const cells = {
      a_text: 'Vessel 1',
      a_integer: 12,
      a_decimal: 0.25,
      a_boolean: true,
      a_date: '2026-06-01',
      a_timestamp: '2026-06-01T08:30:00.000Z',
      a_time: '08:30',
      a_duration: 5400,
      a_well: 'B03',
      a_person: OWNER,
    }

    const fields = await migrator.query<{ id: string; key: string }>(
      `select field_id as id, key from api.dataset_schema_version_fields
        where schema_version_id = $1 order by key`,
      [schema.schema_version_id],
    )

    const dataset = await owner.query<{ id: string }>(
      `insert into api.datasets(workspace_id, schema_version_id, name, created_by_user_id)
       values ($1, $2, 'Every column', $3) returning id`,
      [WS, schema.schema_version_id, OWNER],
    )

    const filled = new Map(Object.entries(cells))

    await rpc(owner, 'commit_dataset_row_batch', {
      p_dataset_id: dataset.rows[0].id,
      p_expected_dataset_revision: 1,
      p_rows: [
        {
          operation: 'create',
          rowId: crypto.randomUUID(),
          values: Object.fromEntries(
            fields.rows.map((field) => [field.id, filled.get(field.key)!]),
          ),
        },
      ],
      p_idempotency_key: 'every-column-input',
    })

    const input = await rpc(owner, 'snapshot_dataset', {
      p_dataset_id: dataset.rows[0].id,
      p_expected_dataset_revision: 2,
      p_label: 'one of each',
    })

    const definition = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'every_column',
      p_name: 'Every column',
    })

    const version = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: definition.id,
      p_configuration: {
        ...pipelineConfig(''),
        parameters: [],
        inputs: [{ name: 'source', required: true }],
        steps: [
          {
            name: 'read',
            kind: 'sql',
            statement: `SELECT ${Object.keys(cells).join(', ')} FROM source`,
          },
          {
            name: 'pass',
            kind: 'sql',
            statement: `SELECT a_text, a_integer, a_decimal, a_boolean, a_date, a_timestamp,
                               a_time, make_interval(secs => a_duration) AS a_duration, a_well, a_person
                          FROM previous
                         WHERE a_integer >= 12 AND a_decimal < 1 AND a_boolean
                           AND a_date + 1 = DATE '2026-06-02' AND a_time > TIME '08:00'
                           AND a_timestamp < TIMESTAMPTZ '2026-06-01T09:00:00Z'`,
          },
          {
            name: 'intervals',
            kind: 'sql',
            statement:
              "SELECT * FROM previous WHERE a_duration > INTERVAL '1 hour'",
          },
        ],
        output: {
          mode: 'create',
          schemaVersionId: schema.schema_version_id,
          datasetName: 'Every column, copied',
          datasetLabel: 'copied',
          fieldMapping: null,
        },
      },
    })

    await publishPipelineVersion(owner, WS, version.id)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: version.id,
      p_trigger_kind: 'manual',
      p_parameters: {},
      p_input_versions: { source: input.id },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    vi.unstubAllEnvs()

    expect(report, JSON.stringify(report)).toMatchObject({ ok: true })

    const valuesOf = async (versionId: string) => {
      const { rows } = await migrator.query(
        `select field_id, text_value, integer_value, numeric_value, boolean_value,
                date_value::text, timestamp_value::text
           from api.dataset_version_values
          where dataset_version_id = $1 order by field_id`,
        [versionId],
      )

      return rows
    }

    const landed = await valuesOf(
      z.string().parse(report.run!.result.outputDatasetVersionId),
    )

    expect(landed).toHaveLength(fields.rows.length)
    expect(landed).toEqual(await valuesOf(input.id))
  })

  describe('Try draft', () => {
    const counts = async () => {
      const { rows } = await migrator.query(
        `select (select count(*) from api.pipeline_runs where workspace_id = $1)::int as runs,
                (select count(*) from api.datasets where workspace_id = $1)::int as datasets,
                (select count(*) from api.dataset_versions where workspace_id = $1)::int as versions,
                (select count(*) from api.pipeline_run_logs where workspace_id = $1)::int as logs`,
        [WS],
      )

      return rows[0]
    }

    it('previews an unsaved configuration and records nothing', async () => {
      const before = await counts()
      const { deps, close } = await makeExecDeps(OWNER)

      const report = await tryPipelineDraft(
        OWNER,
        {
          workspaceId: WS,
          configuration: pipelineConfig(
            'SELECT batch, value * {{factor}} AS scaled FROM measurements',
          ),
          inputVersions: { measurements: inputDatasetVersionId },
          parameters: { factor: 3 },
        },
        deps,
      )

      await close()
      expect(report, JSON.stringify(report)).toMatchObject({
        ok: true,
        wouldWrite: 'create',
      })

      if (!report.ok) return
      expect(report.preview.columns).toEqual(['batch', 'scaled'])
      expect(report.preview.rowCount).toBe(3)
      expect(
        report.preview.rows.map((row) => Number(row[1])).sort((a, b) => a - b),
      ).toEqual([6, 12, 24])
      expect(await counts()).toEqual(before)
    })

    it('names the available columns when the SQL is wrong, still recording nothing', async () => {
      const before = await counts()
      const { deps, close } = await makeExecDeps(OWNER)

      const report = await tryPipelineDraft(
        OWNER,
        {
          workspaceId: WS,
          configuration: pipelineConfig('SELECT bogus FROM measurements'),
          inputVersions: { measurements: inputDatasetVersionId },
          parameters: { factor: 1 },
        },
        deps,
      )

      await close()
      expect(report).toMatchObject({
        ok: false,
        errorCode: 'transform_failed',
      })

      if (!report.ok)
        expect(report.errorMessage).toMatch(/Available: .*measurements\(/)
      expect(await counts()).toEqual(before)
    })

    it('checks the same request a run would, and keeps viewers out', async () => {
      const { deps, close } = await makeExecDeps(OWNER)

      const missing = await tryPipelineDraft(
        OWNER,
        {
          workspaceId: WS,
          configuration: pipelineConfig('SELECT 1 AS x'),
          inputVersions: {},
          parameters: { factor: 1 },
        },
        deps,
      )

      const viewer = await tryPipelineDraft(
        VIEWER,
        {
          workspaceId: WS,
          configuration: pipelineConfig('SELECT 1 AS x'),
          inputVersions: { measurements: inputDatasetVersionId },
          parameters: { factor: 1 },
        },
        deps,
      )

      await close()
      expect(missing).toMatchObject({
        ok: false,
        errorCode: 'invalid_run_request',
      })
      expect(viewer).toMatchObject({
        ok: false,
        errorCode: 'workspace_membership_required',
      })
    })
  })

  it('reuses its created Dataset on later runs, adding a Dataset Version each time', async () => {
    const owner = await actor(OWNER, WS)

    const definition = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'reuse_scale_values',
      p_name: 'Reuse scale values',
    })

    const version = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: definition.id,
      p_configuration: pipelineConfig(
        'SELECT batch, value, value * {{factor}} AS scaled FROM measurements',
      ),
    })

    await publishPipelineVersion(owner, WS, version.id)

    const runWith = async (factor: number) => {
      const run = await rpc(owner, 'start_pipeline_run', {
        p_workspace_id: WS,
        p_definition_version_id: version.id,
        p_trigger_kind: 'manual',
        p_parameters: { factor },
        p_input_versions: { measurements: inputDatasetVersionId },
      })

      const { deps, close } = await makeExecDeps(OWNER)
      const report = await runPipelineExecution(OWNER, run.id, deps)
      await close()
      expect(report.run?.status).toBe('succeeded')

      return z
        .object({
          outputDatasetId: z.string(),
          outputDatasetVersionId: z.string(),
        })
        .parse(report.run?.result)
    }

    const first = await runWith(5)
    const second = await runWith(6)
    expect(second.outputDatasetId).toBe(first.outputDatasetId)
    expect(second.outputDatasetVersionId).not.toBe(first.outputDatasetVersionId)

    const versions = await migrator.query(
      `select count(*)::int as versions,
              (select count(*)::int from api.dataset_rows where dataset_id = $1) as rows
         from api.dataset_versions where dataset_id = $1`,
      [first.outputDatasetId],
    )

    expect(versions.rows[0]).toEqual({ versions: 2, rows: 6 })

    const datasets = await migrator.query(
      `select count(distinct o.dataset_id)::int as count
         from api.pipeline_run_outputs o
         join api.pipeline_runs r on r.id = o.run_id
        where r.definition_version_id = $1`,
      [version.id],
    )

    expect(datasets.rows[0].count).toBe(1)
  })

  it('writes a further output from the step it names, in the same run', async () => {
    const owner = await actor(OWNER, WS)

    const definition = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'two_outputs',
      p_name: 'Two outputs',
    })

    const base = pipelineConfig(
      'SELECT batch, value, value * {{factor}} AS scaled FROM measurements',
    )

    const configuration = {
      ...base,
      steps: [
        {
          name: 'first',
          kind: 'sql',
          statement:
            'SELECT batch, value, value * {{factor}} AS scaled FROM measurements',
        },
        {
          name: 'second',
          kind: 'sql',
          statement: 'SELECT batch, value, 0 AS scaled FROM previous',
        },
      ],
      output: {
        ...base.output,
        datasetName: 'Two outputs first',
        from: 'first',
      },
      moreOutputs: [
        {
          mode: 'create',
          schemaVersionId,
          datasetName: 'Two outputs second',
          datasetLabel: 'second output',
          from: 'second',
        },
      ],
    }

    const version = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: definition.id,
      p_configuration: configuration,
    })

    await publishPipelineVersion(owner, WS, version.id)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: version.id,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 2 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.errorMessage ?? '').toBe('')
    expect(report.run?.status).toBe('succeeded')

    const outputs = await migrator.query(
      `select d.name, (select count(*)::int from api.dataset_rows where dataset_id = d.id) as rows
         from api.pipeline_run_outputs o join api.datasets d on d.id = o.dataset_id
        where o.run_id = $1 order by d.name`,
      [run.id],
    )

    expect(outputs.rows.map((row) => row.name)).toEqual([
      'Two outputs first',
      'Two outputs second',
    ])
    expect(outputs.rows.every((row) => row.rows > 0)).toBe(true)

    const manifest = await migrator.query(
      `select manifest->'furtherOutputs' as further from api.pipeline_run_manifests where run_id = $1`,
      [run.id],
    )

    expect(manifest.rows[0].further).toHaveLength(1)

    const again = await makeExecDeps(OWNER)

    const reproduced = await reproducePipelineRun(
      OWNER,
      { runId: run.id },
      again.deps,
    )

    await again.close()
    expect(reproduced.reproduction?.status).toBe('matches')
    expect(reproduced.reproduction?.summary).toMatchObject({
      furtherOutputs: [{ matches: true }],
    })
  })

  it('keeps reusable parameter sets and checks what a version includes', async () => {
    const owner = await actor(OWNER, WS)

    const set = z.object({ id: z.string(), key: z.string() }).parse(
      await rpc(owner, 'save_pipeline_parameter_set', {
        p_workspace_id: WS,
        p_key: 'aav9-limits',
        p_name: 'AAV9 limits',
        p_parameters: [
          { name: 'ntu_limit', type: 'decimal', required: false, default: 5 },
        ],
        p_description: null,
      }),
    )

    await rpc(owner, 'save_pipeline_parameter_set', {
      p_workspace_id: WS,
      p_key: 'aav9-limits',
      p_name: 'AAV9 limits v2',
      p_parameters: [
        { name: 'ntu_limit', type: 'decimal', required: false, default: 6 },
      ],
      p_description: null,
    })

    const stored = await migrator.query(
      `select name, parameters from api.pipeline_parameter_sets where id = $1`,
      [set.id],
    )

    expect(stored.rows[0].name).toBe('AAV9 limits v2')

    await expect(
      rpc(owner, 'save_pipeline_parameter_set', {
        p_workspace_id: WS,
        p_key: 'bad set',
        p_name: 'x',
        p_parameters: [],
        p_description: null,
      }),
    ).rejects.toThrow(/set key/)

    const definition = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'includes_a_set',
      p_name: 'Includes a set',
    })

    const base = pipelineConfig('SELECT 1 AS x')

    await expect(
      rpc(owner, 'create_pipeline_definition_version', {
        p_workspace_id: WS,
        p_definition_id: definition.id,
        p_configuration: {
          ...base,
          include: [{ set: 'aav9-limits', parameters: ['ntu_limit'] }],
        },
      }),
    ).rejects.toThrow(/include|parameter/i)

    await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: definition.id,
      p_configuration: {
        ...base,
        parameters: [
          // SAFETY: `base` is the configuration this test stored a few lines up; its parameters are a list of objects.

          ...(base.parameters as Array<Record<string, unknown>>),
          { name: 'ntu_limit', type: 'decimal', required: false, default: 6 },
        ],
        include: [{ set: 'aav9-limits', parameters: ['ntu_limit'] }],
      },
    })

    await rpc(owner, 'delete_pipeline_parameter_set', {
      p_workspace_id: WS,
      p_set_id: set.id,
    })

    const gone = await migrator.query(
      `select count(*)::int as n from api.pipeline_parameter_sets where id = $1`,
      [set.id],
    )

    expect(gone.rows[0].n).toBe(0)
  })

  it('refuses a further output that names no step', async () => {
    const owner = await actor(OWNER, WS)

    const definition = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'bad_more_outputs',
      p_name: 'Bad more outputs',
    })

    const base = pipelineConfig('SELECT 1 AS x')

    await expect(
      rpc(owner, 'create_pipeline_definition_version', {
        p_workspace_id: WS,
        p_definition_id: definition.id,
        p_configuration: { ...base, moreOutputs: [{ mode: 'none' }] },
      }),
    ).rejects.toThrow(/moreOutputs\[0\]\.from|which step/)
  })

  it('replays a prior success idempotently for the same canonical inputs', async () => {
    const owner = await actor(OWNER, WS)

    const first = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 10 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    expect(first.input_digest).toMatch(/^[0-9a-f]{64}$/)

    const { deps, close } = await makeExecDeps(OWNER)
    const executed = await runPipelineExecution(OWNER, first.id, deps)
    await close()
    expect(executed.ok).toBe(true)

    const replay = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 10 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    expect(replay.id).toBe(first.id)
    expect(replay.status).toBe('succeeded')
    expect(replay.input_digest).toBe(first.input_digest)
  })

  it('computes a different run identity when parameters change (authoritative digest)', async () => {
    const owner = await actor(OWNER, WS)

    const runA = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 1.5 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    const runB = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 2.5 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    expect(runA.id).not.toBe(runB.id)
    expect(runA.input_digest).not.toBe(runB.input_digest)
  })

  it('computes a different run identity when the input Version changes', async () => {
    const owner = await actor(OWNER, WS)

    const other = await createInputDatasetVersion(
      owner,
      schemaVersionId,
      'pipeline-test-input-diff',
      [
        'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      ],
    )

    const runA = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 2 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    const runB = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 2 },
      p_input_versions: { measurements: other.versionId },
    })

    expect(runA.input_digest).not.toBe(runB.input_digest)
  })

  it('rejects a caller-supplied digest (identity is never caller-chosen)', async () => {
    const owner = await actor(OWNER, WS)

    await expect(
      rpc(owner, 'start_pipeline_run', {
        p_workspace_id: WS,
        p_definition_version_id: pipelineVersionId,
        p_trigger_kind: 'manual',
        p_parameters: { factor: 2 },
        p_input_versions: { measurements: inputDatasetVersionId },
        p_input_digest: 'f'.repeat(64),
        p_retry_of_run_id: null,
        p_trigger_occurrence_id: null,
      }),
    ).rejects.toBeTruthy()
  })

  it('rejects concurrent duplicate runs of the same inputs', async () => {
    const owner = await actor(OWNER, WS)
    await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 2.75 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })
    await expect(
      rpc(owner, 'start_pipeline_run', {
        p_workspace_id: WS,
        p_definition_version_id: pipelineVersionId,
        p_trigger_kind: 'manual',
        p_parameters: { factor: 2.75 },
        p_input_versions: { measurements: inputDatasetVersionId },
      }),
    ).rejects.toMatchObject({ code: 'SB044' })
  })

  it('fails a run whose transform is rejected by the boundary', async () => {
    const owner = await actor(OWNER, WS)

    const def = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'evil_sql',
      p_name: 'Evil SQL',
    })

    const version = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: def.id,
      p_configuration: pipelineConfig('SELECT * FROM api.datasets'),
    })

    await publishPipelineVersion(owner, WS, version.id)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: version.id,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 1 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.ok).toBe(false)
    expect(report.errorCode).toBe('transform_rejected')

    const { rows } = await migrator.query(
      `select status, error_code from api.pipeline_runs where id = $1`,
      [run.id],
    )

    expect(rows[0].status).toBe('failed')
    expect(rows[0].error_code).toBe('transform_rejected')
  })

  it('fails a run whose transform raises a SQL error', async () => {
    const owner = await actor(OWNER, WS)

    const def = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'broken_sql',
      p_name: 'Broken SQL',
    })

    const version = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: def.id,
      p_configuration: pipelineConfig(
        'SELECT nonexistent_column FROM measurements',
      ),
    })

    await publishPipelineVersion(owner, WS, version.id)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: version.id,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 1 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.ok).toBe(false)
    expect(report.errorCode).toBe('transform_failed')

    expect(report.errorMessage).toMatch(
      /Available: measurements\(batch, value, scaled\)/,
    )
  })

  it('keeps a transform that slips past the statement filter inside the sandbox login', async () => {
    const owner = await actor(OWNER, WS)

    const def = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'sandbox_escape',
      p_name: 'Sandbox escape',
    })

    const version = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: def.id,
      p_configuration: pipelineConfig(
        `SELECT w.name AS leaked FROM measurements m, "api"."workspaces" w`,
      ),
    })

    await publishPipelineVersion(owner, WS, version.id)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: version.id,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 1 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.ok).toBe(false)
    expect(report.errorCode).toBe('transform_failed')
    expect(report.errorMessage).toMatch(/permission denied/)
  })

  it('fails a run when an input Dataset Version is missing', async () => {
    const owner = await actor(OWNER, WS)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 1 },
      p_input_versions: {
        measurements: '99999999-9999-4999-8999-999999999999',
      },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.ok).toBe(false)
    expect(report.errorCode).toBe('input_not_found')
  })

  it('retries a failed run as a linked attempt', async () => {
    const owner = await actor(OWNER, WS)

    const def = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'flaky_sql',
      p_name: 'Flaky SQL',
    })

    const version = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: def.id,
      p_configuration: pipelineConfig('SELECT bogus FROM measurements'),
    })

    await publishPipelineVersion(owner, WS, version.id)

    const first = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: version.id,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 1 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    await runPipelineExecution(OWNER, first.id, deps)
    await close()

    await expect(
      rpc(owner, 'start_pipeline_run', {
        p_workspace_id: WS,
        p_definition_version_id: version.id,
        p_trigger_kind: 'manual',
        p_parameters: { factor: 1 },
        p_input_versions: { measurements: inputDatasetVersionId },
      }),
    ).rejects.toMatchObject({ code: 'SB045' })

    const retry = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: version.id,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 1 },
      p_input_versions: { measurements: inputDatasetVersionId },
      p_retry_of_run_id: first.id,
    })

    expect(retry.attempt).toBe(2)
    expect(retry.retry_of_run_id).toBe(first.id)
  })

  it('cancels a running run', async () => {
    const owner = await actor(OWNER, WS)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 1 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    const cancelled = await rpc(owner, 'cancel_pipeline_run', {
      p_workspace_id: WS,
      p_run_id: run.id,
    })

    expect(cancelled.status).toBe('cancelled')
    expect(cancelled.error_code).toBe('cancelled')

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.ok).toBe(true)
    expect(report.run).toMatchObject({ id: run.id, status: 'cancelled' })

    const { rows } = await migrator.query(
      `select status from api.pipeline_runs where id = $1`,
      [run.id],
    )

    expect(rows[0].status).toBe('cancelled')
  })

  it('lets a workspace member run a published version', async () => {
    const member = await actor(MEMBER, WS)

    const run = await rpc(member, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 3 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    expect(run.actor_user_id).toBe(MEMBER)
    const { deps, close } = await makeExecDeps(MEMBER)
    const report = await runPipelineExecution(MEMBER, run.id, deps)
    await close()
    expect(report.ok).toBe(true)
    expect(report.run?.status).toBe('succeeded')
  })

  it('forbids a non-actor writer from finalizing another run or forging logs', async () => {
    const owner = await actor(OWNER, WS)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 7 },
      p_input_versions: { measurements: inputDatasetVersionId },
    })

    const member = await actor(MEMBER, WS)
    await expect(
      rpc(member, 'complete_pipeline_run', {
        p_workspace_id: WS,
        p_run_id: run.id,
        p_result: { forged: true },
      }),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      rpc(member, 'append_pipeline_run_log', {
        p_workspace_id: WS,
        p_run_id: run.id,
        p_level: 'info',
        p_stage: 'forged',
        p_message: 'fake evidence',
      }),
    ).rejects.toMatchObject({ code: '42501' })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.ok).toBe(true)

    const { rows } = await migrator.query(
      `select count(*)::int as n from api.pipeline_run_logs
        where run_id = $1 and stage = 'forged'`,
      [run.id],
    )

    expect(rows[0].n).toBe(0)
  })

  it('rejects viewer run starts (writer-only)', async () => {
    const viewer = await actor(VIEWER, WS)
    await expect(
      rpc(viewer, 'start_pipeline_run', {
        p_workspace_id: WS,
        p_definition_version_id: pipelineVersionId,
        p_trigger_kind: 'manual',
        p_parameters: { factor: 1 },
        p_input_versions: { measurements: inputDatasetVersionId },
      }),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('commits a >1000-row output in chunks and records stage durations (PLAT-05)', async () => {
    const owner = await actor(OWNER, WS)

    const created = await owner.query<{ id: string }>(
      `insert into api.datasets(workspace_id, schema_version_id, name, created_by_user_id)
       values ($1, $2, $3, $4) returning id`,
      [WS, schemaVersionId, 'Bulk input', OWNER],
    )

    const bulkDatasetId = created.rows[0].id
    await migrator.query(
      `insert into api.dataset_rows(id, dataset_id, workspace_id)
       select ('aaab0000-0000-4000-8000-' || lpad(i::text, 12, '0'))::uuid, $1, $2
         from generate_series(1, 1500) i`,
      [bulkDatasetId, WS],
    )

    const bulkFields = await migrator.query<{ id: string; key: string }>(
      `select field_id as id, key from api.dataset_schema_version_fields
        where schema_version_id = $1 and lifecycle = 'active'`,
      [schemaVersionId],
    )

    const fieldId = Object.fromEntries(
      bulkFields.rows.map((f) => [f.key, f.id]),
    )

    await migrator.query(
      `insert into api.dataset_row_values(row_id, field_id, ordinal, text_value)
       select r.id, $2, 0, 'B'
         from api.dataset_rows r where r.dataset_id = $1`,
      [bulkDatasetId, fieldId.batch],
    )
    await migrator.query(
      `insert into api.dataset_row_values(row_id, field_id, ordinal, numeric_value)
       select r.id, $2, 0, ((substring(r.id::text, 25, 12)::integer) * 2.0)::numeric
         from api.dataset_rows r where r.dataset_id = $1`,
      [bulkDatasetId, fieldId.value],
    )
    await migrator.query(
      `insert into api.dataset_versions(
         id, dataset_id, workspace_id, schema_version_id, source_dataset_revision, label, created_by_user_id
       ) values ($1, $2, $3, $4, 1, 'bulk input', $5)`,
      [
        'aaac0000-0000-4000-8000-000000000001',
        bulkDatasetId,
        WS,
        schemaVersionId,
        OWNER,
      ],
    )
    await migrator.query(
      `insert into api.dataset_version_rows(dataset_version_id, row_id, revision)
       select $1, id, revision from api.dataset_rows where dataset_id = $2`,
      ['aaac0000-0000-4000-8000-000000000001', bulkDatasetId],
    )
    await migrator.query(
      `insert into api.dataset_version_values(
         dataset_version_id, row_id, field_id, ordinal, text_value, numeric_value
       )
       select $1, v.row_id, v.field_id, v.ordinal, v.text_value, v.numeric_value
         from api.dataset_row_values v
         join api.dataset_rows r on r.id = v.row_id
        where r.dataset_id = $2`,
      ['aaac0000-0000-4000-8000-000000000001', bulkDatasetId],
    )

    const bulkDefinition = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'bulk_scale_values',
      p_name: 'Bulk scale values',
    })

    const bulkVersion = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: bulkDefinition.id,
      p_configuration: pipelineConfig(
        'SELECT batch, value, value * {{factor}} AS scaled FROM measurements',
      ),
    })

    await publishPipelineVersion(owner, WS, bulkVersion.id)

    const run = await rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: bulkVersion.id,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 3 },
      p_input_versions: {
        measurements: 'aaac0000-0000-4000-8000-000000000001',
      },
    })

    expect(run.status).toBe('running')
    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.ok).toBe(true)
    expect(report.run?.status).toBe('succeeded')

    const result = z
      .object({
        rowCount: z.number(),
        stageDurationsMs: z.object({
          datasetCommit: z.number(),
          datasetSnapshot: z.number(),
        }),
        outputDatasetVersionId: z.string(),
      })
      .parse(report.run?.result)

    expect(result.rowCount).toBe(1500)
    expect(result.outputDatasetVersionId).toEqual(expect.any(String))
    expect(result.stageDurationsMs.datasetCommit).toBeGreaterThan(0)
    expect(result.stageDurationsMs.datasetSnapshot).toBeGreaterThan(0)

    const outputRows = await migrator.query(
      `select count(*)::int as n from api.dataset_version_rows
        where dataset_version_id = $1`,
      [result.outputDatasetVersionId],
    )

    expect(outputRows.rows[0].n).toBe(1500)

    await migrator.query(
      `alter table api.dataset_versions disable trigger prevent_dataset_version_mutation`,
    )
    await migrator.query(
      `alter table api.dataset_version_rows disable trigger prevent_dataset_version_row_mutation`,
    )
    await migrator.query(
      `alter table api.dataset_version_values disable trigger prevent_dataset_version_value_mutation`,
    )

    try {
      await migrator.query(
        `delete from api.pipeline_run_outputs where run_id = $1`,
        [run.id],
      )
      await migrator.query(
        `delete from api.dataset_version_values where dataset_version_id = any($1::uuid[])`,
        [
          [
            'aaac0000-0000-4000-8000-000000000001',
            result.outputDatasetVersionId,
          ],
        ],
      )
      await migrator.query(
        `delete from api.dataset_version_rows where dataset_version_id = any($1::uuid[])`,
        [
          [
            'aaac0000-0000-4000-8000-000000000001',
            result.outputDatasetVersionId,
          ],
        ],
      )
      await migrator.query(
        `delete from api.dataset_versions where id = any($1::uuid[])`,
        [
          [
            'aaac0000-0000-4000-8000-000000000001',
            result.outputDatasetVersionId,
          ],
        ],
      )
    } finally {
      await migrator.query(
        `alter table api.dataset_version_values enable trigger prevent_dataset_version_value_mutation`,
      )
      await migrator.query(
        `alter table api.dataset_version_rows enable trigger prevent_dataset_version_row_mutation`,
      )
      await migrator.query(
        `alter table api.dataset_versions enable trigger prevent_dataset_version_mutation`,
      )
    }

    await migrator.query(`delete from api.dataset_rows where dataset_id = $1`, [
      bulkDatasetId,
    ])
    await migrator.query(`delete from api.datasets where id = $1`, [
      bulkDatasetId,
    ])
  })
})

describe('Pipeline schedules and event triggers (AUTO-02)', () => {
  it('creates an interval schedule and fires it from the sweep', async () => {
    const owner = await actor(OWNER, WS)

    const schedule = await rpc(owner, 'create_pipeline_schedule', {
      p_workspace_id: WS,
      p_definition_id: pipelineDefinitionId,
      p_kind: 'interval',
      p_spec: {
        intervalMinutes: 5,
        inputVersions: { measurements: inputDatasetVersionId },
        parameters: { factor: 2 },
      },
      p_enabled: true,
    })

    expect(schedule.next_run_at).not.toBeNull()

    await migrator.query(
      `update api.pipeline_schedules set next_run_at = now() - interval '1 minute' where id = $1`,
      [schedule.id],
    )
    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()

    const schedulerDeps = {
      connect: () => Promise.resolve(schedulerConnection(conn)),
      run: async (actorId: string, runId: string) => {
        const { deps, close } = await makeExecDeps(actorId)
        const report = await runPipelineExecution(actorId, runId, deps)
        await close()

        return report
      },
    }

    const started = await sweepPipelines(schedulerDeps)
    await conn.end()
    expect(started).toBeGreaterThanOrEqual(1)

    const { rows } = await migrator.query(
      `select count(*)::int as n from api.pipeline_runs
        where definition_version_id = $1 and trigger_kind = 'scheduled'`,
      [pipelineVersionId],
    )

    expect(rows[0].n).toBeGreaterThanOrEqual(1)
  })

  it('fires an event schedule when a Dataset Version is created', async () => {
    const owner = await actor(OWNER, WS)
    await rpc(owner, 'create_pipeline_schedule', {
      p_workspace_id: WS,
      p_definition_id: pipelineDefinitionId,
      p_kind: 'event',
      p_spec: {
        eventType: 'dataset.versioned',
        inputName: 'measurements',
        parameters: { factor: 5 },
      },
      p_enabled: true,
    })

    const { datasetId, versionId } = await createInputDatasetVersion(
      owner,
      schemaVersionId,
      'pipeline-test-input-2',
      [
        '44444444-4444-4444-8444-444444444444',
        '55555555-5555-4555-8555-555555555555',
        '66666666-6666-4666-8666-666666666666',
      ],
    )

    expect(versionId).not.toBeNull()
    expect(datasetId).not.toBeNull()

    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()

    const schedulerDeps = {
      connect: () => Promise.resolve(schedulerConnection(conn)),
      run: async (actorId: string, runId: string) => {
        const { deps, close } = await makeExecDeps(actorId)
        const report = await runPipelineExecution(actorId, runId, deps)
        await close()

        return report
      },
    }

    const started = await sweepPipelines(schedulerDeps)
    await conn.end()
    expect(started).toBeGreaterThanOrEqual(1)

    const { rows } = await migrator.query(
      `select count(*)::int as n from api.pipeline_runs
        where definition_version_id = $1 and trigger_kind = 'event'`,
      [pipelineVersionId],
    )

    expect(rows[0].n).toBeGreaterThanOrEqual(1)
  })
  it('validates event specs on update the same way as on create', async () => {
    const owner = await actor(OWNER, WS)

    const schedule = await rpc(owner, 'create_pipeline_schedule', {
      p_workspace_id: WS,
      p_definition_id: pipelineDefinitionId,
      p_kind: 'event',
      p_spec: {
        eventType: 'dataset.versioned',
        inputName: 'measurements',
      },
      p_enabled: true,
    })

    const update = (spec: z.input<typeof pipelineJsonObjectSchema>) =>
      rpc(owner, 'update_pipeline_schedule', {
        p_workspace_id: WS,
        p_schedule_id: schedule.id,
        p_kind: 'event',
        p_spec: spec,
        p_enabled: true,
      })

    await expect(
      update({
        eventType: 'pipeline.run.reproduced',
        inputName: 'measurements',
      }),
    ).rejects.toMatchObject({ code: 'SB034' })
    await expect(
      update({
        eventType: 'dataset.versioned',
        datasetId: 'not-a-uuid',
        inputName: 'measurements',
      }),
    ).rejects.toMatchObject({ code: 'SB034' })
    await expect(
      update({
        eventType: 'dataset.versioned',
        datasetId: 42,
        inputName: 'measurements',
      }),
    ).rejects.toMatchObject({ code: 'SB034' })

    const updated = await update({
      eventType: 'dataset_version_created',
      inputName: 'measurements',
    })

    expect(updated.spec.eventType).toBe('dataset.versioned')
  })

  it('create path still rejects invalid event specs', async () => {
    const owner = await actor(OWNER, WS)

    const create = (spec: z.input<typeof pipelineJsonObjectSchema>) =>
      rpc(owner, 'create_pipeline_schedule', {
        p_workspace_id: WS,
        p_definition_id: pipelineDefinitionId,
        p_kind: 'event',
        p_spec: spec,
        p_enabled: true,
      })

    await expect(
      create({ eventType: 'dataset.versioned', datasetId: 'not-a-uuid' }),
    ).rejects.toMatchObject({ code: 'SB034' })
    await expect(create({ eventType: 'nope.notreal' })).rejects.toMatchObject({
      code: 'SB034',
    })
  })

  it('records run outputs and stage logs for provenance', async () => {
    const { rows: outputs } = await migrator.query(
      `select run_id, dataset_id, dataset_version_id from api.pipeline_run_outputs limit 1`,
    )

    expect(outputs.length).toBeGreaterThan(0)

    const { rows: logs } = await migrator.query(
      `select stage, level from api.pipeline_run_logs
        where run_id = $1 order by sequence`,
      [outputs[0].run_id],
    )

    expect(logs.map((l) => l.stage)).toEqual(
      expect.arrayContaining(['start', 'inputs', 'transform', 'output']),
    )
  })

  async function makeSweepDeps(conn: PgClient): Promise<PipelineSchedulerDeps> {
    return {
      connect: () => Promise.resolve(schedulerConnection(conn)),
      run: async (actorId: string, runId: string) => {
        const { deps, close } = await makeExecDeps(actorId)
        const report = await runPipelineExecution(actorId, runId, deps)
        await close()

        return report
      },
    }
  }

  it('dedupes a duplicate schedule sweep by trigger occurrence', async () => {
    const owner = await actor(OWNER, WS)

    const schedule = await rpc(owner, 'create_pipeline_schedule', {
      p_workspace_id: WS,
      p_definition_id: pipelineDefinitionId,
      p_kind: 'interval',
      p_spec: {
        intervalMinutes: 5,
        inputVersions: { measurements: inputDatasetVersionId },
        parameters: { factor: 4 },
      },
      p_enabled: true,
    })

    const dueAt = new Date(Date.now() - 60_000)
    await migrator.query(
      `update api.pipeline_schedules set next_run_at = $2 where id = $1`,
      [schedule.id, dueAt.toISOString()],
    )
    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()
    const deps = await makeSweepDeps(conn)
    expect(await sweepPipelines(deps)).toBeGreaterThanOrEqual(1)
    const occurrenceId = `sched:${schedule.id}:${dueAt.toISOString().replace(/[:.]/g, '-')}`

    const { rows: first } = await migrator.query(
      `select count(*)::int as n from api.pipeline_runs
        where trigger_occurrence_id = $1`,
      [occurrenceId],
    )

    expect(first[0].n).toBe(1)

    await migrator.query(
      `update api.pipeline_schedules set next_run_at = $2 where id = $1`,
      [schedule.id, dueAt.toISOString()],
    )
    await sweepPipelines(deps)
    await conn.end()

    const { rows: after } = await migrator.query(
      `select count(*)::int as n from api.pipeline_runs
        where trigger_occurrence_id = $1`,
      [occurrenceId],
    )

    expect(after[0].n).toBe(1)
  })

  it('recovers a crashed scheduled occurrence via a sweep, retrying the same occurrence', async () => {
    const owner = await actor(OWNER, WS)

    const schedule = await rpc(owner, 'create_pipeline_schedule', {
      p_workspace_id: WS,
      p_definition_id: pipelineDefinitionId,
      p_kind: 'interval',
      p_spec: {
        intervalMinutes: 5,
        inputVersions: { measurements: inputDatasetVersionId },
        parameters: { factor: 6 },
      },
      p_enabled: true,
    })

    const dueAt = new Date(Date.now() - 60_000)
    await migrator.query(
      `update api.pipeline_schedules set next_run_at = $2 where id = $1`,
      [schedule.id, dueAt.toISOString()],
    )
    const occurrenceId = `sched:${schedule.id}:${dueAt.toISOString().replace(/[:.]/g, '-')}`

    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()

    const crashDeps = await makeSweepDeps(conn)
    crashDeps.run = async () => undefined
    const started = await sweepPipelines(crashDeps)
    expect(started).toBeGreaterThanOrEqual(1)

    const { rows: crashedRows } = await migrator.query(
      `select id, status, attempt, schedule_id from api.pipeline_runs
        where trigger_occurrence_id = $1`,
      [occurrenceId],
    )

    expect(crashedRows).toHaveLength(1)
    expect(crashedRows[0].status).toBe('running')
    expect(crashedRows[0].attempt).toBe(1)
    expect(crashedRows[0].schedule_id).toBe(schedule.id)
    const crashedRunId = crashedRows[0].id

    const { rows: nextRows } = await migrator.query(
      `select next_run_at from api.pipeline_schedules where id = $1`,
      [schedule.id],
    )

    expect(new Date(nextRows[0].next_run_at).getTime()).toBeGreaterThan(
      dueAt.getTime(),
    )

    await crashWorker(crashedRunId)
    const deps = await makeSweepDeps(conn)
    expect(await sweepPipelines(deps)).toBeGreaterThanOrEqual(1)
    await conn.end()

    const { rows } = await migrator.query(
      `select id, status, error_code, attempt, retry_of_run_id
         from api.pipeline_runs
        where trigger_occurrence_id = $1
        order by started_at`,
      [occurrenceId],
    )

    expect(rows).toHaveLength(2)
    expect(rows[0].id).toBe(crashedRunId)
    expect(rows[0].status).toBe('failed')
    expect(rows[0].error_code).toBe('stale_run_reconciled')
    expect(rows[1].status).not.toBe('running')
    expect(rows[1].attempt).toBe(2)
    expect(rows[1].retry_of_run_id).toBe(crashedRunId)
  })

  it('fires an instrument-filtered event schedule only for versions imported from that instrument', async () => {
    const owner = await actor(OWNER, WS)

    const instrumentRows = await migrator.query<{ id: string }>(
      `insert into api.instruments(workspace_id,name,instrument_type)
       values($1,'Sweep filter reader A','qpcr'),($1,'Sweep filter reader B','qpcr')
       returning id`,
      [WS],
    )

    const [instrumentA, instrumentB] = instrumentRows.rows.map((r) => r.id)

    const schedule = await rpc(owner, 'create_pipeline_schedule', {
      p_workspace_id: WS,
      p_definition_id: pipelineDefinitionId,
      p_kind: 'event',
      p_spec: {
        eventType: 'dataset.versioned',
        instrumentId: instrumentA,
        inputName: 'measurements',
        parameters: { factor: 3 },
      },
      p_enabled: true,
    })

    await migrator.query(
      `update api.pipeline_schedules set enabled = false
        where kind = 'event' and id <> $1`,
      [schedule.id],
    )

    const fromA = await createInputDatasetVersion(
      owner,
      schemaVersionId,
      'pipeline-sweep-instrument-a',
      [
        'bbbb0000-0000-4000-8000-000000000001',
        'bbbb0000-0000-4000-8000-000000000002',
        'bbbb0000-0000-4000-8000-000000000003',
      ],
    )

    const fromB = await createInputDatasetVersion(
      owner,
      schemaVersionId,
      'pipeline-sweep-instrument-b',
      [
        'bbbb0000-0000-4000-8000-000000000004',
        'bbbb0000-0000-4000-8000-000000000005',
        'bbbb0000-0000-4000-8000-000000000006',
      ],
    )

    await createInputDatasetVersion(
      owner,
      schemaVersionId,
      'pipeline-sweep-instrument-none',
      [
        'bbbb0000-0000-4000-8000-000000000007',
        'bbbb0000-0000-4000-8000-000000000008',
        'bbbb0000-0000-4000-8000-000000000009',
      ],
    )

    for (const [dataset, version, instrument, key] of [
      [fromA.datasetId, fromA.versionId, instrumentA, 'sweep-import-a'],
      [fromB.datasetId, fromB.versionId, instrumentB, 'sweep-import-b'],
    ] as const) {
      const file = await migrator.query<{ id: string }>(
        `insert into api.dataset_import_files(workspace_id,filename,byte_size,checksum,storage_key,format,status,created_by_user_id)
         values($1,$2,64,repeat('b',64),$3,'csv','parsed',$4) returning id`,
        [WS, `${key}.csv`, `imports/${key}.csv`, OWNER],
      )

      await migrator.query(
        `insert into api.dataset_imports(workspace_id,dataset_id,instrument_id,file_id,snapshot_version_id,
                                         status,idempotency_key,created_by_user_id)
         values($1,$2,$3,$4,$5,'committed',$6,$7)`,
        [WS, dataset, instrument, file.rows[0].id, version, key, OWNER],
      )
    }

    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()
    const deps = await makeSweepDeps(conn)
    expect(await sweepPipelines(deps)).toBe(1)

    expect(await sweepPipelines(deps)).toBe(0)
    await conn.end()

    const { rows } = await migrator.query<{
      input_versions: Record<string, string>
    }>(
      `select input_versions from api.pipeline_runs
        where schedule_id = $1 and trigger_kind = 'event'`,
      [schedule.id],
    )

    expect(rows).toHaveLength(1)
    expect(rows[0].input_versions.measurements).toBe(fromA.versionId)
  })

  it('recovers a crashed event occurrence via a sweep, retrying the same event occurrence', async () => {
    const owner = await actor(OWNER, WS)

    const schedule = await rpc(owner, 'create_pipeline_schedule', {
      p_workspace_id: WS,
      p_definition_id: pipelineDefinitionId,
      p_kind: 'event',
      p_spec: {
        eventType: 'dataset.versioned',
        inputName: 'measurements',
        parameters: { factor: 7 },
      },
      p_enabled: true,
    })

    await migrator.query(
      `update api.pipeline_schedules set enabled = false
        where kind = 'event' and id <> $1`,
      [schedule.id],
    )

    const { datasetId, versionId } = await createInputDatasetVersion(
      owner,
      schemaVersionId,
      'pipeline-test-input-crash',
      [
        'aaaa0000-0000-4000-8000-000000000001',
        'aaaa0000-0000-4000-8000-000000000002',
        'aaaa0000-0000-4000-8000-000000000003',
      ],
    )

    await rpc(owner, 'update_pipeline_schedule', {
      p_workspace_id: WS,
      p_schedule_id: schedule.id,
      p_kind: 'event',
      p_spec: {
        eventType: 'dataset.versioned',
        datasetId,
        inputName: 'measurements',
        parameters: { factor: 7 },
      },
      p_enabled: true,
    })

    const { rows: evt } = await migrator.query(
      `select id, sequence from api.change_events
        where entity_type = 'dataset_version' and entity_uuid = $1`,
      [versionId],
    )

    expect(evt).toHaveLength(1)
    const occurrenceId = `evt:${evt[0].id}:${schedule.id}`

    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()

    const crashDeps = await makeSweepDeps(conn)
    crashDeps.run = async () => undefined
    await sweepPipelines(crashDeps)

    const { rows: crashedRows } = await migrator.query(
      `select id, status from api.pipeline_runs where trigger_occurrence_id = $1`,
      [occurrenceId],
    )

    expect(crashedRows).toHaveLength(1)
    expect(crashedRows[0].status).toBe('running')
    const crashedRunId = crashedRows[0].id

    const { rows: cursorRows } = await migrator.query(
      `select last_evaluated_sequence from api.pipeline_schedules where id = $1`,
      [schedule.id],
    )

    expect(
      Number(cursorRows[0].last_evaluated_sequence),
    ).toBeGreaterThanOrEqual(Number(evt[0].sequence))

    await crashWorker(crashedRunId)
    const deps = await makeSweepDeps(conn)
    await sweepPipelines(deps)
    await conn.end()

    const { rows } = await migrator.query(
      `select id, status, error_code, attempt, retry_of_run_id
         from api.pipeline_runs
        where trigger_occurrence_id = $1
        order by started_at`,
      [occurrenceId],
    )

    expect(rows).toHaveLength(2)
    expect(rows[0].id).toBe(crashedRunId)
    expect(rows[0].status).toBe('failed')
    expect(rows[0].error_code).toBe('stale_run_reconciled')
    expect(rows[1].status).not.toBe('running')
    expect(rows[1].attempt).toBe(2)
    expect(rows[1].retry_of_run_id).toBe(crashedRunId)
    expect(datasetId).not.toBeNull()
  })

  it('does not consume an event whose run start fails; retries then abandons durably', async () => {
    const owner = await actor(OWNER, WS)

    const failingSchedule = await rpc(owner, 'create_pipeline_schedule', {
      p_workspace_id: WS,
      p_definition_id: pipelineDefinitionId,
      p_kind: 'event',
      p_spec: {
        eventType: 'dataset.versioned',
        inputName: 'measurements',

        inputVersions: { bogus: '00000000-0000-4000-8000-000000000000' },
        parameters: { factor: 9 },
      },
      p_enabled: true,
    })

    const { datasetId, versionId } = await createInputDatasetVersion(
      owner,
      schemaVersionId,
      'pipeline-test-input-fail',
      [
        '77777777-7777-4777-8777-777777777777',
        '88888888-8888-4888-8888-888888888888',
        '99999999-9999-4999-8999-999999999999',
      ],
    )

    expect(versionId).not.toBeNull()

    await rpc(owner, 'update_pipeline_schedule', {
      p_workspace_id: WS,
      p_schedule_id: failingSchedule.id,
      p_kind: 'event',
      p_spec: {
        eventType: 'dataset.versioned',
        datasetId,
        inputName: 'measurements',
        inputVersions: { bogus: '00000000-0000-4000-8000-000000000000' },
        parameters: { factor: 9 },
      },
      p_enabled: true,
    })
    await migrator.query(
      `update api.pipeline_schedules set enabled = false
        where kind = 'event' and id <> $1`,
      [failingSchedule.id],
    )

    const { rows: startCursor } = await migrator.query(
      `select last_evaluated_sequence from api.pipeline_schedules where id = $1`,
      [failingSchedule.id],
    )

    expect(startCursor[0].last_evaluated_sequence).not.toBeNull()

    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()
    const deps = await makeSweepDeps(conn)

    await sweepPipelines(deps)

    const { rows: cursor } = await migrator.query(
      `select last_evaluated_sequence from api.pipeline_schedules where id = $1`,
      [failingSchedule.id],
    )

    expect(cursor[0].last_evaluated_sequence).toBe(
      startCursor[0].last_evaluated_sequence,
    )

    const { rows: failures } = await migrator.query(
      `select status, attempt from api.pipeline_trigger_failures
        where schedule_id = $1 order by created_at desc limit 1`,
      [failingSchedule.id],
    )

    expect(failures.length).toBeGreaterThan(0)
    expect(failures[0].status).toBe('pending')

    await sweepPipelines(deps)
    await sweepPipelines(deps)
    await conn.end()

    const { rows: abandoned } = await migrator.query(
      `select status, attempt from api.pipeline_trigger_failures
        where schedule_id = $1 order by created_at desc limit 1`,
      [failingSchedule.id],
    )

    expect(abandoned[0].status).toBe('abandoned')
    expect(Number(abandoned[0].attempt)).toBeGreaterThanOrEqual(3)

    const { rows: advanced } = await migrator.query(
      `select last_evaluated_sequence from api.pipeline_schedules where id = $1`,
      [failingSchedule.id],
    )

    expect(Number(advanced[0].last_evaluated_sequence)).toBeGreaterThan(0)
  })

  it('pins the crashed Pipeline Version on stale recovery — a retry never silently upgrades to a newer version', async () => {
    const owner = await actor(OWNER, WS)

    const def = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: 'repro_v1_v2',
      p_name: 'Repro V1/V2',
      p_description: null,
    })

    const v1 = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: def.id,
      p_configuration: pipelineConfig(
        'SELECT batch, value, value * {{factor}} AS scaled FROM measurements',
      ),
    })

    await publishPipelineVersion(owner, WS, v1.id)

    const schedule = await rpc(owner, 'create_pipeline_schedule', {
      p_workspace_id: WS,
      p_definition_id: def.id,
      p_kind: 'interval',
      p_spec: {
        intervalMinutes: 5,
        inputVersions: { measurements: inputDatasetVersionId },
        parameters: { factor: 8 },
      },
      p_enabled: true,
    })

    const dueAt = new Date(Date.now() - 60_000)
    await migrator.query(
      `update api.pipeline_schedules set next_run_at = $2 where id = $1`,
      [schedule.id, dueAt.toISOString()],
    )
    const occurrenceId = `sched:${schedule.id}:${dueAt.toISOString().replace(/[:.]/g, '-')}`

    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()

    const crashDeps = await makeSweepDeps(conn)
    crashDeps.run = async () => undefined
    expect(await sweepPipelines(crashDeps)).toBeGreaterThanOrEqual(1)

    const { rows: crashed } = await migrator.query(
      `select id, definition_version_id from api.pipeline_runs
        where trigger_occurrence_id = $1`,
      [occurrenceId],
    )

    expect(crashed).toHaveLength(1)
    expect(crashed[0].definition_version_id).toBe(v1.id)
    await crashWorker(crashed[0].id)

    const v2 = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: def.id,
      p_configuration: pipelineConfig(
        'SELECT batch, value, value * {{factor}} + 1 AS scaled FROM measurements',
      ),
    })

    await publishPipelineVersion(owner, WS, v2.id)

    const newDueAt = new Date(Date.now() - 30_000)
    await migrator.query(
      `update api.pipeline_schedules set next_run_at = $2 where id = $1`,
      [schedule.id, newDueAt.toISOString()],
    )
    const newOccurrenceId = `sched:${schedule.id}:${newDueAt.toISOString().replace(/[:.]/g, '-')}`

    const deps = await makeSweepDeps(conn)
    expect(await sweepPipelines(deps)).toBeGreaterThanOrEqual(1)
    await conn.end()

    const { rows: retries } = await migrator.query(
      `select id, definition_version_id, attempt, retry_of_run_id, status, error_code
         from api.pipeline_runs
        where trigger_occurrence_id = $1
        order by started_at`,
      [occurrenceId],
    )

    expect(retries).toHaveLength(2)
    expect(retries[0].id).toBe(crashed[0].id)
    expect(retries[0].status).toBe('failed')
    expect(retries[0].error_code).toBe('stale_run_reconciled')
    expect(retries[1].attempt).toBe(2)
    expect(retries[1].retry_of_run_id).toBe(crashed[0].id)

    expect(retries[1].definition_version_id).toBe(v1.id)
    expect(retries[1].definition_version_id).not.toBe(v2.id)

    const { rows: fresh } = await migrator.query(
      `select definition_version_id from api.pipeline_runs
        where trigger_occurrence_id = $1`,
      [newOccurrenceId],
    )

    expect(fresh).toHaveLength(1)
    expect(fresh[0].definition_version_id).toBe(v2.id)
  })
})

describe('Pipeline workflow extensions', () => {
  async function workflow(config: z.input<typeof pipelineJsonObjectSchema>) {
    const owner = await actor(OWNER, WS)

    const definition = await rpc(owner, 'create_pipeline_definition', {
      p_workspace_id: WS,
      p_key: `workflow_${crypto.randomUUID().replaceAll('-', '')}`,
      p_name: 'Workflow proof',
    })

    const version = await rpc(owner, 'create_pipeline_definition_version', {
      p_workspace_id: WS,
      p_definition_id: definition.id,
      p_configuration: config,
    })

    await publishPipelineVersion(owner, WS, version.id)

    return rpc(owner, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: version.id,
      p_trigger_kind: 'manual',
      p_parameters: {},
      p_input_versions: {},
    })
  }

  it('chains Python and SQL with no input datasets and records step provenance', async () => {
    const runtime = 'sheetbase/python@sha256:' + 'a'.repeat(64)

    const run = await workflow({
      configVersion: 2,
      mode: 'standard',
      parameters: [],
      inputs: [],
      pythonRuntime: runtime,
      steps: [
        {
          name: 'analysis',
          kind: 'python',
          statement: 'def transform(inputs, parameters): return [{"value": 3}]',
        },

        {
          name: 'double_value',
          kind: 'sql',
          statement: 'SELECT value * 2 AS scaled FROM previous',
        },
      ],
      output: { mode: 'none' },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    deps.executePython = async (input) => {
      expect(input.inputs).toEqual({})
      expect(input.runtime).toBe(runtime)

      return { rows: [{ value: 3 }], logs: ['analysis complete'], runtime }
    }

    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report).toMatchObject({
      ok: true,
      run: { status: 'succeeded', result: { rowCount: 1 } },
    })

    const logs = await migrator.query(
      "SELECT detail FROM api.pipeline_run_logs WHERE run_id=$1 AND stage='step' ORDER BY sequence",
      [run.id],
    )

    expect(logs.rows.map((row) => row.detail.language)).toEqual([
      'python',
      'sql',
    ])

    const outputs = await migrator.query(
      'SELECT count(*)::int AS count FROM api.pipeline_run_outputs WHERE run_id=$1',
      [run.id],
    )

    expect(outputs.rows[0].count).toBe(0)
  })

  it('executes the real Python worker and SQL sandbox for trial and published run with a signed manifest', async () => {
    const runtime = `local-worker-contract@sha256:${createHash('sha256').update(readFileSync('docker/pipeline-python/worker.py')).digest('hex')}`

    const config = {
      configVersion: 2,
      mode: 'standard',
      parameters: [],
      inputs: [],
      pythonRuntime: runtime,
      steps: [
        {
          name: 'analysis',
          kind: 'python',
          statement:
            'import pandas as pd\ndef transform(inputs, parameters):\n    print("real Python executed")\n    return pd.DataFrame({"batch": ["A", "B"], "value": [7, 19]})',
        },

        {
          name: 'scale',
          kind: 'sql',
          statement:
            'select batch, value, value * 3 as scaled from previous order by value',
        },
      ],
      output: {
        mode: 'create',
        schemaVersionId,
        datasetName: 'Real Python output',
        datasetLabel: 'Real Python acceptance',
        fieldMapping: null,
      },
    }

    const realPython: NonNullable<
      PipelineExecuteDeps['executePython']
    > = async (input) => {
      const result = spawnSync(
        process.env.PIPELINE_ACCEPTANCE_PYTHON ?? 'python3',
        ['-I', 'docker/pipeline-python/worker.py'],
        {
          input: JSON.stringify(input),
          encoding: 'utf8',
          timeout: 30_000,
          env: { PATH: process.env.PATH },
        },
      )

      expect(result.status, result.stderr).toBe(0)

      const body = z
        .object({
          rows: pythonResultRowsSchema,
          logs: z.array(z.string()),
        })
        .parse(JSON.parse(result.stdout))

      expect(body.logs).toContain('real Python executed')
      expect(body.rows).toEqual([
        { batch: 'A', value: 7 },
        { batch: 'B', value: 19 },
      ])

      return { ...body, runtime }
    }

    const before = (
      await migrator.query(`select
        (select count(*) from api.pipeline_runs)::int as runs,
        (select count(*) from api.pipeline_run_logs)::int as logs,
        (select count(*) from api.pipeline_run_manifests)::int as manifests`)
    ).rows[0]

    const trialDeps = await makeExecDeps(OWNER)
    trialDeps.deps.executePython = realPython

    try {
      const trial = await tryPipelineDraft(
        OWNER,
        {
          workspaceId: WS,
          configuration: config,
          inputVersions: {},
          parameters: {},
        },
        trialDeps.deps,
      )

      expect(trial).toMatchObject({
        ok: true,
        wouldWrite: 'create',
        preview: {
          columns: ['batch', 'value', 'scaled'],
          rows: [
            ['A', 7, 21],
            ['B', 19, 57],
          ],
          rowCount: 2,
        },
      })
    } finally {
      await trialDeps.close()
    }

    expect(
      (
        await migrator.query(`select
        (select count(*) from api.pipeline_runs)::int as runs,
        (select count(*) from api.pipeline_run_logs)::int as logs,
        (select count(*) from api.pipeline_run_manifests)::int as manifests`)
      ).rows[0],
    ).toEqual(before)
    const run = await workflow(config)
    const execution = await makeExecDeps(OWNER)
    execution.deps.executePython = realPython

    try {
      const report = await runPipelineExecution(OWNER, run.id, execution.deps)
      expect(report).toMatchObject({
        ok: true,
        run: {
          status: 'succeeded',
          result: {
            resultPreview: {
              rows: [
                ['A', 7, 21],
                ['B', 19, 57],
              ],
            },
          },
        },
      })
    } finally {
      await execution.close()
    }

    const stored = (
      await migrator.query(
        `select manifest,manifest_digest,previous_digest,signature
        from api.pipeline_run_manifests where run_id=$1`,
        [run.id],
      )
    ).rows[0]

    expect(
      stored.manifest.steps.map((step: { language: string }) => step.language),
    ).toEqual(['python', 'sql'])
    expect(stored.manifest.outputs.rowCount).toBe(2)

    const values = await migrator.query(
      `select v.numeric_value from api.dataset_version_values v
        join api.dataset_schema_version_fields f on f.field_id=v.field_id
        where v.dataset_version_id=$1 and f.key='scaled' order by v.numeric_value`,
      [stored.manifest.outputs.datasetVersionId],
    )

    expect(values.rows.map((row) => Number(row.numeric_value))).toEqual([
      21, 57,
    ])
    expect(
      verifyRunManifest(
        {
          manifest: stored.manifest,
          manifestDigest: stored.manifest_digest,
          previousDigest: stored.previous_digest,
          signature: stored.signature,
        },
        signingKey,
      ),
    ).toMatchObject({ digestMatches: true, signatureValid: true })
  })

  it('rolls back a new dataset if a later webhook target is unavailable', async () => {
    const run = await workflow({
      configVersion: 2,
      mode: 'standard',
      parameters: [],
      inputs: [],
      steps: [
        {
          name: 'analysis',
          kind: 'sql',
          statement: "SELECT 'x'::text AS batch, 2 AS value, 4 AS scaled",
        },
        {
          name: 'tell_hook',
          kind: 'notify',
          notify: { subscriptionId: '00000000-0000-4000-8000-000000000099' },
        },
      ],
      output: {
        mode: 'create',
        schemaVersionId,
        datasetName: 'Must roll back',
        datasetLabel: 'result',
      },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.ok).toBe(false)

    const datasets = await migrator.query(
      "SELECT count(*)::int AS count FROM api.datasets WHERE workspace_id=$1 AND name='Must roll back'",
      [WS],
    )

    expect(datasets.rows[0].count).toBe(0)

    const status = await migrator.query(
      'SELECT status FROM api.pipeline_runs WHERE id=$1',
      [run.id],
    )

    expect(status.rows[0].status).toBe('failed')
  })

  it('creates a project and experiment through named ELN actions without any dataset', async () => {
    const run = await workflow({
      configVersion: 2,
      mode: 'standard',
      parameters: [],
      inputs: [],
      steps: [
        {
          name: 'project',
          kind: 'action',
          action: {
            operation: 'create_project',
            arguments: { p_title: 'Action-created project' },
          },
        },
        {
          name: 'experiment',
          kind: 'action',
          action: {
            operation: 'create_model_record',
            arguments: {
              p_project_id: { $ref: 'actions.project.id' },
              p_kind: 'experiment',
              p_title: 'Action-created experiment',
            },
          },
        },
      ],
      output: { mode: 'none' },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.ok).toBe(true)

    const actions = z
      .object({
        project: z.object({ id: z.string() }),
        experiment: z.object({
          id: z.string(),
          created_by_user_id: z.string(),
        }),
      })
      .parse(report.run?.result.actions)

    expect(actions.experiment.created_by_user_id).toBe(OWNER)

    const created = await migrator.query(
      'SELECT project_id, workspace_id FROM api.records WHERE id=$1',
      [actions.experiment.id],
    )

    expect(created.rows[0]).toEqual({
      project_id: actions.project.id,
      workspace_id: WS,
    })
  })

  it('says which action failed and why, and keeps nothing the run made', async () => {
    const run = await workflow({
      configVersion: 2,
      mode: 'standard',
      parameters: [],
      inputs: [],
      steps: [
        {
          name: 'project',
          kind: 'action',
          action: {
            operation: 'create_project',
            arguments: { p_title: 'Project of a failed run' },
          },
        },
        {
          name: 'experiment',
          kind: 'action',
          action: {
            operation: 'create_model_record',
            arguments: {
              p_project_id: { $ref: 'actions.project.missing' },
              p_kind: 'experiment',
              p_title: 'Never made',
            },
          },
        },
      ],
      output: { mode: 'none' },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.errorCode).toBe('action_failed')
    expect(report.errorMessage).toMatch(
      /^Action experiment \(.+\): Action reference actions\.project\.missing was not found\./,
    )

    const failure = await migrator.query(
      `SELECT detail->>'step' AS step FROM api.pipeline_run_logs
        WHERE run_id=$1 AND level='error'`,
      [run.id],
    )
    expect(failure.rows).toEqual([{ step: 'experiment' }])

    const kept = await migrator.query(
      `SELECT id FROM api.projects WHERE title='Project of a failed run'`,
    )
    expect(kept.rows).toEqual([])
  })

  it('proposes a notebook block instead of inserting it when the action says propose', async () => {
    const record = (
      await migrator.query<{ id: string; structure_version: number }>(
        `INSERT INTO api.records(
           workspace_id, kind, identifier, title, status, created_by_user_id)
         VALUES($1,'experiment','EXP-031-PROPOSE','Proposal target','in_progress',$2)
         RETURNING id, structure_version`,
        [WS, OWNER],
      )
    ).rows[0]

    const run = await workflow({
      configVersion: 2,
      mode: 'standard',
      parameters: [],
      inputs: [],
      steps: [
        {
          name: 'summary',
          kind: 'action',
          action: {
            operation: 'insert_block',
            mode: 'propose',
            arguments: {
              p_record_id: record.id,
              p_type: 'rich_text',
              p_payload: { doc: { type: 'doc', content: [] } },
              p_expected_structure_version: record.structure_version,
            },
          },
        },
      ],
      output: { mode: 'none' },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    await close()
    expect(report.ok).toBe(true)

    const { summary: proposed } = z
      .object({
        summary: z.object({
          id: z.string(),
          operation_kind: z.string(),
          status: z.string(),
          provenance: z.object({ kind: z.string(), runId: z.string() }),
        }),
      })
      .parse(report.run?.result.actions)

    expect(proposed.operation_kind).toBe('notebook_block.insert')

    expect(proposed.status).toBe('pending')
    expect(proposed.provenance.kind).toBe('pipeline')
    expect(proposed.provenance.runId).toBe(run.id)

    const blocks = await migrator.query(
      `SELECT id FROM api.blocks WHERE record_id=$1`,
      [record.id],
    )

    expect(blocks.rows).toEqual([])
  })

  it('releases a settled run artifacts once, keeping them only if the run proposed something', async () => {
    const run = await workflow({
      configVersion: 2,
      mode: 'standard',
      parameters: [],
      inputs: [],
      steps: [],
      output: { mode: 'none' },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    const report = await runPipelineExecution(OWNER, run.id, deps)
    expect(report.ok).toBe(true)

    const urlBefore = process.env.PIPELINE_PYTHON_RUNNER_URL
    const tokenBefore = process.env.PIPELINE_PYTHON_RUNNER_TOKEN
    process.env.PIPELINE_PYTHON_RUNNER_URL = 'http://127.0.0.1:9'
    process.env.PIPELINE_PYTHON_RUNNER_TOKEN = 'r'.repeat(32)
    let first: Awaited<ReturnType<typeof releaseSettledRunArtefacts>>

    try {
      first = await releaseSettledRunArtefacts(deps)
    } finally {
      if (urlBefore === undefined) delete process.env.PIPELINE_PYTHON_RUNNER_URL
      else process.env.PIPELINE_PYTHON_RUNNER_URL = urlBefore

      if (tokenBefore === undefined)
        delete process.env.PIPELINE_PYTHON_RUNNER_TOKEN
      else process.env.PIPELINE_PYTHON_RUNNER_TOKEN = tokenBefore
    }

    expect(first.failed).toBeGreaterThanOrEqual(1)

    const unmarked = await migrator.query(
      `SELECT 1 FROM api.pipeline_artefact_releases WHERE run_id = $1`,
      [run.id],
    )

    expect(unmarked.rows).toEqual([])
    await close()
  })

  it('marks a run released once the runner has released its files', async () => {
    const run = await workflow({
      configVersion: 2,
      mode: 'standard',
      parameters: [],
      inputs: [],
      steps: [],
      output: { mode: 'none' },
    })

    const { deps, close } = await makeExecDeps(OWNER)
    await runPipelineExecution(OWNER, run.id, deps)

    delete process.env.PIPELINE_PYTHON_RUNNER_URL
    const first = await releaseSettledRunArtefacts(deps)
    expect(first.released).toBeGreaterThanOrEqual(1)

    const marked = await migrator.query<{ kept: boolean }>(
      `SELECT kept FROM api.pipeline_artefact_releases WHERE kept = false`,
    )

    expect(marked.rows.length).toBeGreaterThanOrEqual(1)

    for (let tick = 0; tick < 20; tick += 1) {
      const pass = await releaseSettledRunArtefacts(deps)

      if (pass.released === 0 && pass.failed === 0) break
    }

    const settled = await releaseSettledRunArtefacts(deps)
    expect(settled.released).toBe(0)
    await close()
  })

  it("does not let a viewer fail another user's running pipeline", async () => {
    const run = await workflow({
      configVersion: 2,
      mode: 'standard',
      parameters: [],
      inputs: [],
      steps: [],
      output: { mode: 'none' },
    })

    const { deps, close } = await makeExecDeps(VIEWER)
    const report = await runPipelineExecution(VIEWER, run.id, deps)
    await close()
    expect(report.errorCode).toBe('workspace_membership_required')

    const status = await migrator.query(
      'SELECT status FROM api.pipeline_runs WHERE id=$1',
      [run.id],
    )

    expect(status.rows[0].status).toBe('running')
  })

  it('cancels while Python is working and commits no output', async () => {
    const runtime = 'sheetbase/python@sha256:' + 'a'.repeat(64)

    const run = await workflow({
      configVersion: 2,
      mode: 'standard',
      parameters: [],
      inputs: [],
      pythonRuntime: runtime,
      steps: [
        {
          name: 'analysis',
          kind: 'python',
          statement: 'def transform(inputs, parameters): return []',
        },
      ],
      output: { mode: 'none' },
    })

    let release!: () => void
    let entered!: () => void

    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    const ready = new Promise<void>((resolve) => {
      entered = resolve
    })

    const { deps, close } = await makeExecDeps(OWNER)
    deps.executePython = async () => {
      entered()
      await gate

      return { rows: [], logs: [], runtime }
    }

    const execution = runPipelineExecution(OWNER, run.id, deps)
    await ready
    const owner = await actor(OWNER, WS)

    try {
      await owner.query("SET statement_timeout = '1500ms'")

      const cancelled = await rpc(owner, 'cancel_pipeline_run', {
        p_workspace_id: WS,
        p_run_id: run.id,
      })

      expect(cancelled.status).toBe('cancelled')
    } finally {
      release()
    }

    const report = await execution
    await close()
    expect(report.errorCode).toBe('run_cancelled')

    const status = await migrator.query(
      'SELECT status FROM api.pipeline_runs WHERE id=$1',
      [run.id],
    )

    expect(status.rows[0].status).toBe('cancelled')
  })
  it('executes and replays an authenticated incoming webhook against the real database', async () => {
    const token = 'a'.repeat(43)
    const admin = new PgClient({ connectionString: superuserTestUrl() })
    await admin.connect()
    await admin.query(
      'INSERT INTO internal.pipeline_webhook_triggers(definition_id,workspace_id,created_by_user_id,secret_hash) VALUES($1,$2,$3,$4)',
      [
        pipelineDefinitionId,
        WS,
        OWNER,
        createHash('sha256').update(token).digest('hex'),
      ],
    )
    await admin.end()

    const webhookDeps = {
      getSession: async () => null,
      connect: async () => {
        const conn = new PgClient({ connectionString: superuserTestUrl() })
        await conn.connect()
        clients.push(conn)

        return execConnection(conn)()
      },

      enqueue: async () => {},
    }

    const request = () =>
      new Request(
        `http://localhost/api/pipelines/webhook/${pipelineDefinitionId}`,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${token}`,
            'idempotency-key': 'webhook-db-proof',
          },
          body: JSON.stringify({
            parameters: { factor: 3 },
            inputVersions: { measurements: inputDatasetVersionId },
          }),
        },
      )

    const first = await handlePipelineWebhook(
      request(),
      pipelineDefinitionId,
      webhookDeps,
    )

    expect(first.status).toBe(202)
    const accepted = await first.json()
    expect(accepted.status).toBe('running')
    await processQueue()

    const repeated = await handlePipelineWebhook(
      request(),
      pipelineDefinitionId,
      webhookDeps,
    )

    expect(repeated.status).toBe(200)
    expect(await repeated.json()).toEqual({
      runId: accepted.runId,
      status: 'succeeded',
    })
  })

  it('separates deliberate manual invocations while rejecting changed inputs for the same invocation', async () => {
    const owner = await actor(OWNER, WS)

    const invoke = (occurrence: string, factor = 2) =>
      rpc(owner, 'start_pipeline_run', {
        p_workspace_id: WS,
        p_definition_version_id: pipelineVersionId,
        p_trigger_kind: 'manual',
        p_parameters: { factor },
        p_input_versions: { measurements: inputDatasetVersionId },
        p_retry_of_run_id: null,
        p_trigger_occurrence_id: occurrence,
      })

    const key = `manual:${crypto.randomUUID()}`
    const one = await invoke(key)
    const two = await invoke(`manual:${crypto.randomUUID()}`)
    expect(one.id).not.toBe(two.id)
    await expect(invoke(key, 4)).rejects.toMatchObject({ code: 'SB034' })
  })
})

describe('Pipeline run queue (PIPE-EXEC)', () => {
  beforeEach(async () => {
    await migrator.query(
      `update internal.pipeline_run_jobs
          set state = 'done', finished_at = now(), claimed_by = null, lease_expires_at = null
        where state in ('queued', 'claimed')`,
    )
  })

  it('queues a run in the same transaction that starts it', async () => {
    const runId = await startQueuedRun(101)
    const job = await jobFor(runId)
    expect(job).toMatchObject({
      kind: 'execute',
      state: 'queued',
      attempts: 0,
      actor_user_id: OWNER,
      workspace_id: WS,
    })
    expect(await runStatus(runId)).toBe('running')
  })

  it('executes a queued run on a worker and settles the job', async () => {
    const runId = await startQueuedRun(102)
    expect(await processQueue()).toBe(1)
    expect(await runStatus(runId)).toBe('succeeded')
    expect(await jobFor(runId)).toMatchObject({
      state: 'done',
      attempts: 1,
      claimed_by: null,
      last_error: null,
    })
  })

  it('never hands one job to two workers', async () => {
    const runIds = await Promise.all(
      [103, 104, 105, 106, 107, 108].map(startQueuedRun),
    )

    const [a, b] = await Promise.all([
      processQueue('worker-a'),
      processQueue('worker-b'),
    ])

    expect(a + b).toBeGreaterThanOrEqual(runIds.length)

    for (const id of runIds) {
      expect(await runStatus(id)).toBe('succeeded')
      expect((await jobFor(id)).attempts).toBe(1)
    }
  })

  it('lets another worker take a job whose lease expired, and the first worker lose it', async () => {
    const runId = await startQueuedRun(109)
    const conn = await workerDeps('a').connect()
    const first = await claimPipelineJob(conn, 'worker-a', 60)
    expect(first?.runId).toBe(runId)

    expect(await claimPipelineJob(conn, 'worker-b', 60)).toBeNull()
    await migrator.query(
      `update internal.pipeline_run_jobs set lease_expires_at = now() - interval '1 second' where id = $1`,
      [first!.id],
    )
    const second = await claimPipelineJob(conn, 'worker-b', 60)
    expect(second).toMatchObject({ id: first!.id, attempts: 2 })
    expect(await heartbeatPipelineJob(conn, first!.id, 'worker-a')).toBe(false)
    expect(await heartbeatPipelineJob(conn, first!.id, 'worker-b')).toBe(true)
    await conn.end()
  })

  it('fails the run visibly when a job is abandoned with no attempts left', async () => {
    const runId = await startQueuedRun(110)
    const conn = await workerDeps('a').connect()
    const job = await claimPipelineJob(conn, 'worker-a', 60)
    await migrator.query(
      `update internal.pipeline_run_jobs
          set attempts = max_attempts, lease_expires_at = now() - interval '1 second'
        where id = $1`,
      [job!.id],
    )
    expect(await claimPipelineJob(conn, 'worker-b', 60)).toBeNull()
    expect(await reapAbandonedJobs(conn, workerDeps('b'))).toBe(1)
    await conn.end()
    expect(await jobFor(runId)).toMatchObject({ state: 'dead' })

    const { rows } = await migrator.query(
      'select status, error_code from api.pipeline_runs where id = $1',
      [runId],
    )

    expect(rows[0]).toEqual({ status: 'failed', error_code: 'worker_lost' })
  })

  it('retries a worker error with backoff, then abandons and fails the run', async () => {
    const runId = await startQueuedRun(111)

    const deps = {
      ...workerDeps('flaky'),
      execute: async () => {
        throw new Error('connection reset')
      },
    }

    expect(await runPipelineJobs(deps)).toBe(1)
    let job = await jobFor(runId)
    expect(job).toMatchObject({
      state: 'queued',
      attempts: 1,
      last_error: 'connection reset',
    })

    expect(await runPipelineJobs(deps)).toBe(0)

    for (const attempt of [2, 3]) {
      await migrator.query(
        `update internal.pipeline_run_jobs set available_at = now() where id = $1`,
        [job.id],
      )
      expect(await runPipelineJobs(deps)).toBe(1)
      job = await jobFor(runId)
      expect(job.attempts).toBe(attempt)
    }

    expect(job.state).toBe('dead')

    const { rows } = await migrator.query(
      'select status, error_code from api.pipeline_runs where id = $1',
      [runId],
    )

    expect(rows[0]).toEqual({ status: 'failed', error_code: 'job_failed' })
  })

  it('does not reconcile a long-queued run as stale while its job is live', async () => {
    const runId = await startQueuedRun(112)
    await migrator.query(
      `update api.pipeline_runs set started_at = now() - interval '2 hours' where id = $1`,
      [runId],
    )
    const owner = await actor(OWNER, WS)

    const again = () =>
      rpc(owner, 'start_pipeline_run', {
        p_workspace_id: WS,
        p_definition_version_id: pipelineVersionId,
        p_trigger_kind: 'manual',
        p_parameters: { factor: 112 },
        p_input_versions: { measurements: inputDatasetVersionId },
      })

    await expect(again()).rejects.toMatchObject({ code: 'SB044' })
    expect(await runStatus(runId)).toBe('running')

    await migrator.query(
      `update internal.pipeline_run_jobs set enqueued_at = now() - interval '2 hours' where run_id = $1`,
      [runId],
    )
    await again()

    const { rows } = await migrator.query(
      'select status, error_code from api.pipeline_runs where id = $1',
      [runId],
    )

    expect(rows[0]).toEqual({
      status: 'failed',
      error_code: 'stale_run_reconciled',
    })
  })

  it('queues over HTTP without executing, then reports the run and its job', async () => {
    const runId = await startQueuedRun(113)
    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()

    const deps = {
      getSession: async () => ({ user: { id: OWNER } }),
      connect: async () => ({
        ...(await execConnection(conn)()),
        end: async () => {},
      }),
      wake: () => {},
    }

    const post = (user = OWNER) =>
      handlePipelineExecute(
        new Request('http://localhost/api/pipelines/execute', {
          method: 'POST',
          body: JSON.stringify({ runId }),
        }),
        { ...deps, getSession: async () => ({ user: { id: user } }) },
      )

    const queued = await post()
    expect(queued.status).toBe(202)
    expect((await queued.json()).status).toBe('running')

    const logs = await migrator.query(
      'select count(*)::int as n from api.pipeline_run_logs where run_id = $1',
      [runId],
    )

    expect(logs.rows[0].n).toBe(0)

    expect((await post()).status).toBe(202)

    const open = await migrator.query(
      `select count(*)::int as n from internal.pipeline_run_jobs
        where run_id = $1 and state in ('queued', 'claimed')`,
      [runId],
    )

    expect(open.rows[0].n).toBe(1)

    expect((await post(VIEWER)).status).toBe(422)

    const state = async () =>
      (
        await handlePipelineRunState(
          new Request(`http://localhost/api/pipelines/execute?runId=${runId}`),
          deps,
        )
      ).json()

    expect(await state()).toMatchObject({
      run: { status: 'running' },
      job: { state: 'queued', kind: 'execute' },
    })
    await processQueue()
    expect(await state()).toMatchObject({
      run: { status: 'succeeded' },
      job: { state: 'done', attempts: 1 },
    })
    expect((await post()).status).toBe(200)
    await conn.end()
  })
})

describe('Pipeline run manifests (PIPE-EXEC)', () => {
  interface ManifestRow {
    run_id: string
    sequence: string
    manifest: RunManifest
    manifest_digest: string
    previous_digest: string | null
    signature: string | null
    key_id: string | null
  }

  const manifests = async (): Promise<ManifestRow[]> =>
    (
      await migrator.query<ManifestRow>(
        `select m.run_id, m.sequence::text as sequence, m.manifest, m.manifest_digest,
                m.previous_digest, m.signature, m.key_id
           from api.pipeline_run_manifests m where m.workspace_id = $1 order by m.sequence`,
        [WS],
      )
    ).rows

  it('records a signed manifest for a succeeded run, in the run transaction', async () => {
    const runId = await startQueuedRun(201)
    await processQueue()
    expect(await runStatus(runId)).toBe('succeeded')
    const row = (await manifests()).find((m) => m.run_id === runId)!
    expect(row).toBeDefined()
    const { manifest } = row
    expect(manifest).toMatchObject({
      schema: 'sheetbase.pipeline-run-manifest/1',
      run: {
        id: runId,
        workspaceId: WS,
        actorUserId: OWNER,
        triggerKind: 'manual',
      },
      definition: {
        versionId: pipelineVersionId,
        versionNumber: expect.any(Number),
      },
      parameters: { factor: 201 },
      executor: { sandboxRole: 'pipeline_sandbox' },
    })

    expect(manifest.inputs).toHaveLength(1)
    expect(manifest.inputs[0]).toMatchObject({
      name: 'measurements',
      datasetVersionId: inputDatasetVersionId,
      rowCount: 3,
    })
    expect(manifest.inputs[0].contentDigest).toMatch(/^[0-9a-f]{64}$/)

    const run = await migrator.query(
      'select result from api.pipeline_runs where id = $1',
      [runId],
    )

    expect(manifest.outputs).toMatchObject({
      datasetVersionId: run.rows[0].result.outputDatasetVersionId,
      rowCount: 3,
    })
    expect(manifest.steps).toHaveLength(1)
    expect(row.key_id).toMatch(/^[0-9a-f]{16}$/)
    expect(
      verifyRunManifest(
        {
          manifest,
          manifestDigest: row.manifest_digest,
          previousDigest: row.previous_digest,
          signature: row.signature,
        },
        signingKey,
      ),
    ).toMatchObject({ digestMatches: true, signatureValid: true })
  })

  it('gives the same pinned input the same digest and different outputs different digests', async () => {
    await startQueuedRun(202)
    await startQueuedRun(203)
    await processQueue()

    const byFactor = async (factor: string) =>
      (
        await migrator.query<Pick<ManifestRow, 'manifest'>>(
          `select m.manifest from api.pipeline_run_manifests m
             join api.pipeline_runs r on r.id = m.run_id
            where r.parameters->>'factor' = $1`,
          [factor],
        )
      ).rows[0].manifest

    const [first, second] = await Promise.all([
      byFactor('202'),
      byFactor('203'),
    ])

    expect(first.inputs[0].contentDigest).toBe(second.inputs[0].contentDigest)
    expect(first.outputs.contentDigest).not.toBe(second.outputs.contentDigest)
  })

  it('chains each workspace manifest to the one before it', async () => {
    await processQueue()
    const rows = await manifests()
    expect(rows.length).toBeGreaterThan(2)
    rows.forEach((row, index) => {
      expect(Number(row.sequence)).toBe(index + 1)
      expect(row.previous_digest).toBe(
        index === 0 ? null : rows[index - 1].manifest_digest,
      )
      expect(
        verifyRunManifest(
          {
            manifest: row.manifest,
            manifestDigest: row.manifest_digest,
            previousDigest: row.previous_digest,
            signature: row.signature,
          },
          signingKey,
          index === 0 ? null : rows[index - 1].manifest_digest,
        ),
      ).toEqual({ digestMatches: true, signatureValid: true, chainValid: true })
    })
  })

  it('cannot be edited, removed or truncated, even by the migration owner', async () => {
    const [row] = await manifests()
    await expect(
      migrator.query(
        `update api.pipeline_run_manifests set manifest_digest = repeat('0', 64) where run_id = $1`,
        [row.run_id],
      ),
    ).rejects.toMatchObject({ message: /immutable/ })
    await expect(
      migrator.query(
        'delete from api.pipeline_run_manifests where run_id = $1',
        [row.run_id],
      ),
    ).rejects.toMatchObject({ message: /immutable/ })
    await expect(
      migrator.query('truncate api.pipeline_run_manifests'),
    ).rejects.toMatchObject({ message: /immutable/ })

    await expect(
      migrator.query('delete from api.pipeline_runs where id = $1', [
        row.run_id,
      ]),
    ).rejects.toBeDefined()
  })

  it('is readable by the workspace and writable by no application role', async () => {
    const [row] = await manifests()
    const member = await actor(MEMBER, WS)

    const visible = await member.query(
      'select run_id from api.pipeline_run_manifests where run_id = $1',
      [row.run_id],
    )

    expect(visible.rows).toHaveLength(1)
    await expect(
      member.query(
        `update api.pipeline_run_manifests set signature = null where run_id = $1`,
        [row.run_id],
      ),
    ).rejects.toMatchObject({ code: '42501' })
    await expect(
      member.query('delete from api.pipeline_run_manifests'),
    ).rejects.toMatchObject({ code: '42501' })
  })

  it('serves the manifest with the key and the server-side verification', async () => {
    const [row] = await manifests()
    const conn = new PgClient({ connectionString: superuserTestUrl() })
    await conn.connect()

    const get = async (runId: string, user = OWNER) =>
      handlePipelineManifest(
        new Request(`http://localhost/api/pipelines/manifest?runId=${runId}`),
        {
          getSession: async () => ({ user: { id: user } }),
          connect: async () => ({
            ...(await execConnection(conn)()),
            end: async () => {},
          }),
        },
      )

    const response = await get(row.run_id)
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body).toMatchObject({
      runId: row.run_id,
      sequence: 1,
      manifestDigest: row.manifest_digest,
      keyId: row.key_id,
      signatureAlgorithm: 'ed25519',
      verification: {
        digestMatches: true,
        signatureValid: true,
        chainValid: true,
      },
    })
    expect(body.publicKey).toBe(signingKey)

    const failed = await startQueuedRun(204)
    await migrator.query(
      `update internal.pipeline_run_jobs set state = 'done', finished_at = now(), claimed_by = null, lease_expires_at = null where run_id = $1`,
      [failed],
    )
    expect((await get(failed)).status).toBe(404)
    await conn.end()
  })
})

describe('Pipeline input dataset access', () => {
  const PROJECT = 'a0050000-0000-4000-8000-000000000001'
  let restrictedVersionId: string

  beforeAll(async () => {
    await migrator.query(
      `insert into api.projects(id, workspace_id, key, title, lead_user_id)
       values ($1, $2, 'PIRLS', 'Restricted pipeline project', $3)`,
      [PROJECT, WS, OWNER],
    )
    await migrator.query(
      `insert into api.project_access(workspace_id, project_id, user_id, can_view, granted_by_user_id)
       values ($1, $2, $3, true, $3) on conflict do nothing`,
      [WS, PROJECT, OWNER],
    )

    const owner = await actor(OWNER, WS)

    const restricted = await createInputDatasetVersion(
      owner,
      schemaVersionId,
      'pipeline-test-input-restricted',
      [
        'a1111111-1111-4111-8111-111111111111',
        'a2222222-2222-4222-8222-222222222222',
        'a3333333-3333-4333-8333-333333333333',
      ],
    )

    await migrator.query(
      `update api.datasets set primary_project_id = $1 where id = $2`,
      [PROJECT, restricted.datasetId],
    )
    restrictedVersionId = restricted.versionId
  })

  const draft = async (userId: string) => {
    const { deps, close } = await makeExecDeps(userId)

    const report = await tryPipelineDraft(
      userId,
      {
        workspaceId: WS,
        configuration: pipelineConfig(
          'SELECT batch, value * {{factor}} AS scaled FROM measurements',
        ),
        inputVersions: { measurements: restrictedVersionId },
        parameters: { factor: 2 },
      },
      deps,
    )

    await close()

    return report
  }

  it('previews the restricted dataset for a user who can view its project', async () => {
    const report = await draft(OWNER)
    expect(report, JSON.stringify(report)).toMatchObject({ ok: true })

    if (report.ok) expect(report.preview.rowCount).toBe(3)
  })

  it('refuses a draft preview to a writer without project access', async () => {
    const report = await draft(MEMBER)
    expect(report).toMatchObject({ ok: false, errorCode: 'input_not_found' })

    if (!report.ok) expect(report.preview).toBeUndefined()
  })

  it('refuses a manual run to a writer without project access', async () => {
    const member = await actor(MEMBER, WS)

    const run = await rpc(member, 'start_pipeline_run', {
      p_workspace_id: WS,
      p_definition_version_id: pipelineVersionId,
      p_trigger_kind: 'manual',
      p_parameters: { factor: 2 },
      p_input_versions: { measurements: restrictedVersionId },
    })

    const before = await migrator.query(
      `select count(*)::int as n from api.dataset_versions where workspace_id = $1`,
      [WS],
    )

    const { deps, close } = await makeExecDeps(MEMBER)
    const report = await runPipelineExecution(MEMBER, run.id, deps)
    await close()
    expect(report.ok).toBe(false)
    expect(report.errorCode).toBe('input_not_found')

    const after = await migrator.query(
      `select count(*)::int as n from api.dataset_versions where workspace_id = $1`,
      [WS],
    )

    expect(after.rows[0].n).toBe(before.rows[0].n)
  })
})
