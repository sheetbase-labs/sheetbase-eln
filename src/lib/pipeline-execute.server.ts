import { logger } from '#/lib/logger'
import { isWorkspaceWriterRole } from '#/lib/workspace-roles'
import { parseWellPosition } from '#/lib/well-person'
import { z } from 'zod'
import { proposedColumns } from '#/lib/pipelines/proposal-columns'
import {
  PREVIEW_MAX_COLUMNS,
  PREVIEW_MAX_ROWS,
  buildResultPreview,
  readResultPreview,
} from '#/lib/pipelines/result-preview'
import type { ResultPreview } from '#/lib/pipelines/result-preview'
import { describeGateBlock } from '#/lib/data-contracts/gate'
import type { ContractGateReport } from '#/lib/data-contracts/types'
import {
  PipelinePythonError,
  executePythonTransform,
  releasePythonArtefacts,
  pythonInputRowsSchema,
  pythonInputsSchema,
} from './pipeline-python.server'
import type {
  PythonTransformUsage,
  pythonInputValueSchema,
  pythonInputRowSchema,
} from './pipeline-python.server'
import { queuePipelineNotifications } from './pipeline-notifications.server'
import {
  executePipelineActions,
  PipelineEndStepError,
} from './pipeline-actions.server'
import { PluginStepError, runPluginStep } from './pipeline-plugin-step.server'
import {
  WebCallError,
  defaultWebCallDeps,
  latestResponseFinder,
  loadRunResponses,
  newWebCallSession,
  persistRunResponses,
  runManifestResponses,
  runWebCallStep,
} from './pipeline-web-call.server'
import type {
  RecordedResponse,
  WebCallDeps,
  WebCallSession,
} from './pipeline-web-call.server'
import type { ExtensionRuntimeDeps } from './extensions/runtime.server'
import {
  digestInput,
  digestRows,
  recordRunManifest,
} from './pipeline-manifest.server'
import type { RunManifest, ManifestJson } from './pipeline-manifest.server'
import {
  SandboxSession,
  SandboxUnavailableError,
  connectPipelineSandbox,
} from './pipeline-sandbox.server'
import type { ConnectSandbox, SandboxColumn } from './pipeline-sandbox.server'
import type { QueryResultRow } from 'pg'
import {
  pipelineJsonObjectSchema,
  pipelineJsonValueSchema,
} from './pipelines/types'
import { configForWire } from './pipelines/step-list'

import { metrics, sizeBucketFor } from '#/lib/metrics'
import type { PipelineStage } from '#/lib/metrics'
import type {
  PipelineAskStep,
  PipelineConfig,
  PipelineDataStep,
  PipelineOutput,
  PipelineRemoteJobStep,
} from './pipelines/config'
import { loadLakeTables } from './pipeline-lakehouse.server'
import { remoteRowsOf, runRemoteJobStep } from './pipeline-hpc.server'
import type { RemoteJobDeps, RemoteJobRow } from './pipeline-hpc.server'
import type { ObjectStorage } from './file-storage/types'
import {
  validatePipelineConfig,
  validatePipelineRunRequest,
  findPipelineConfirmStep,
  pipelineActionSteps,
  pipelineDataSteps,
  stepRuns,
  confirmExpiryHours,
  confirmNoAnswerOutcome,
  validateConfirmAnswer,
} from './pipelines/config'
import type {
  PipelineReproductionSummary,
  PipelineReproductionWire,
  PipelineRunWire,
  PipelineTrialLogEntry,
  PipelineTrialWire,
} from './pipelines/types'
import {
  DEFAULT_REPRODUCE_TOLERANCE,
  diffMatches,
  diffResultRows,
} from './pipelines/reproduce-diff'
import type { DiffExample } from './pipelines/reproduce-diff'
import {
  checkTransformStatement,
  substituteParameters,
  wrapTransformStatement,
} from './pipelines/statement'
import {
  INPUT_ROW_LIMIT,
  INPUT_FIELD_LIMIT,
  RESULT_CELL_LIMIT,
  EXECUTION_TIMEOUT_SECONDS,
} from './pipeline-limits'
import { parseDuration, parseTimeOfDay } from './time-duration'

export type PipelineErrorCode =
  | 'workspace_membership_required'
  | 'run_not_found'
  | 'workspace_busy'
  | 'run_not_running'
  | 'invalid_configuration'
  | 'invalid_run_request'
  | 'input_not_found'
  | 'input_too_large'
  | 'transform_rejected'
  | 'transform_failed'
  | 'transform_timed_out'
  | 'row_limit_exceeded'
  | 'output_schema_not_found'
  | 'output_target_not_found'
  | 'output_column_mapping'
  | 'output_value_invalid'
  | 'dataset_commit_failed'
  | 'contract_blocked'
  | 'action_failed'
  | 'run_cancelled'
  | 'run_not_waiting'
  | 'prompt_not_found'
  | 'confirm_not_asked'
  | 'invalid_answer'
  | 'prompt_expired'
  | 'confirm_expired'
  | 'waiting_expired'
  | 'run_not_finished'
  | 'reproduce_no_baseline'
  | 'pipeline_internal'

class PipelineStepError extends Error {
  readonly code: PipelineErrorCode
  constructor(code: PipelineErrorCode, message: string) {
    super(message)
    this.name = 'PipelineStepError'
    this.code = code
  }
}

export interface PipelineExecuteReport {
  ok: boolean
  run?: PipelineRunWire | null
  errorCode?: PipelineErrorCode
  errorMessage?: string
}

interface QueryResult<T extends QueryResultRow> {
  rows: T[]

  rowCount?: number | null
}

export interface ExecConnection {
  query: <T extends QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<QueryResult<T>>
  begin: () => Promise<void>
  commit: () => Promise<void>
  rollback: () => Promise<void>
  end: () => Promise<void>
}

export interface PipelineExecuteDeps {
  getSession: (headers: Headers) => Promise<{ user: { id: string } } | null>
  connect: () => Promise<ExecConnection>
  executePython?: typeof executePythonTransform

  sandbox?: ConnectSandbox

  plugins?: ExtensionRuntimeDeps

  remote?: RemoteJobDeps

  lakeStorage?: Pick<ObjectStorage, 'getStream'>

  webCalls?: WebCallDeps
}

interface ExternalStepDeps {
  remote?: RemoteJobDeps
  lakeStorage?: Pick<ObjectStorage, 'getStream'>

  recorded?: boolean

  web?: WebCallSession
}

function externalSteps(deps: PipelineExecuteDeps): ExternalStepDeps {
  return { remote: deps.remote, lakeStorage: deps.lakeStorage }
}

type SqlResultValue = z.infer<typeof pythonInputValueSchema>

type SqlResultRow = z.infer<typeof pythonInputRowSchema>

type PythonFailureDetail = {
  step: string
  logs?: PipelinePythonError['logs']
  line?: PipelinePythonError['line']
}

type PipelineJsonObject = z.infer<typeof pipelineJsonObjectSchema>

// The runner pin a setup file's Python pipeline carries until an admin pins
// the real one (see lab_setup_pending_runtime).
const PENDING_RUNTIME = /^sheetbase-pending\/runtime@sha256:0{64}$/

const numericResultSchema = z.union([
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
])

interface RunRow {
  id: string
  workspace_id: string
  definition_version_id: string
  trigger_kind: string
  status: string
  attempt: number
  retry_of_run_id: string | null
  trigger_occurrence_id: string | null
  schedule_id: string | null
  input_digest: string | null
  parameters: PipelineRunWire['parameters']
  input_versions: Record<string, string>

  result?: PipelineRunWire['result']
  actor_user_id: string | null
  actor_credential_id: string | null
  version_number: number
  configuration: unknown
  definition_name: string

  definition_id?: string

  pendingLogs?: PendingLog[]

  trial?: TrialLogEntry[]
}

type TrialLogEntry = PipelineTrialLogEntry

interface PendingLog {
  level: 'info' | 'warning' | 'error'
  stage: string
  message: string
  detail: SqlResultRow
}

interface SchemaFieldRow {
  field_id: string
  key: string
  logical_type: string
  nullable: boolean
}

export async function runPipelineExecution(
  actor: string,
  runId: string,
  deps: PipelineExecuteDeps,
): Promise<PipelineExecuteReport> {
  const conn = await deps.connect()
  await conn.begin()
  const startedAt = Date.now()
  let workStarted = false
  let enforceDeadline = false
  const query = conn.query.bind(conn)
  conn.query = async <T extends QueryResultRow>(
    statement: string,
    values?: unknown[],
  ) => {
    if (enforceDeadline && Date.now() - startedAt > 600_000) {
      throw new PipelineStepError(
        'transform_timed_out',
        'The pipeline exceeded its ten-minute execution budget.',
      )
    }

    return query<T>(statement, values)
  }

  metrics.pipelineActiveRuns.inc()

  const observeStage = (stage: PipelineStage, ms: number) => {
    metrics.pipelineStageDuration.observe({ stage }, ms / 1000)
  }

  try {
    const run = await loadRun(conn, runId)

    if (!run) {
      await conn.rollback()

      return {
        ok: false,
        errorCode: 'run_not_found',
        errorMessage: 'Pipeline run not found.',
      }
    }

    await assertMember(conn, run.workspace_id, actor)

    if (run.status !== 'running') {
      const finished = await conn.query<PipelineRunWire>(
        'SELECT * FROM api.pipeline_runs WHERE id = $1',
        [run.id],
      )

      await conn.rollback()

      return { ok: true, run: finished.rows[0] ?? null }
    }

    await setRunActorClaims(conn, run)

    const { rows: executionLock } = await conn.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS acquired',
      [runId],
    )

    if (executionLock[0]?.acquired === false) {
      await conn.rollback()

      return {
        ok: false,
        errorCode: 'run_not_running',
        errorMessage: 'This run is already executing.',
      }
    }

    if (!(await tryPipelineExecutionLock(conn, run))) {
      await conn.rollback()

      return {
        ok: false,
        errorCode: 'workspace_busy',
        errorMessage: 'Another run of this pipeline is executing.',
      }
    }

    await conn.query('SAVEPOINT sb_pipeline_work')
    workStarted = true
    enforceDeadline = true
    run.pendingLogs = []

    const config = parseConfig(run.configuration)
    const requestErrors = validateRunRequest(config, run)

    if (requestErrors) {
      throw new PipelineStepError('invalid_run_request', requestErrors)
    }

    await log(conn, run, 'info', 'start', 'Pipeline execution started.', {
      definitionVersion: run.definition_version_id,
      triggerKind: run.trigger_kind,
      attempt: run.attempt,
    })

    const materializeStarted = Date.now()
    const materialized = await materializeInputs(conn, run)
    const materializeMs = Date.now() - materializeStarted
    observeStage('materialize_inputs', materializeMs)
    await log(
      conn,
      run,
      'info',
      'inputs',
      'Input Dataset Versions materialized.',
      {
        inputs: materialized.map((m) => ({ name: m.name, rows: m.rowCount })),
        durationMs: materializeMs,
      },
    )

    const answeredPrompts = await loadAnsweredPrompts(conn, run.id)

    const transformStarted = Date.now()
    const web = newWebCallSession('live', [], { deps: deps.webCalls })

    const transform = await withSandbox(conn, deps, (sandbox) =>
      executeSteps(
        conn,
        run,
        config,
        deps.executePython ?? executePythonTransform,
        sandbox,
        answeredPrompts,
        deps.plugins,
        { ...externalSteps(deps), web },
      ),
    )

    const transformMs = Date.now() - transformStarted

    if (transform.kind === 'cancelled') {
      await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_work')
      await conn.commit()
      metrics.pipelineRuns.inc({
        trigger_kind: run.trigger_kind,
        outcome: 'cancelled',
      })

      return {
        ok: false,
        errorCode: 'run_cancelled',
        errorMessage: 'Run was cancelled.',
      }
    }

    if (transform.kind === 'error') {
      observeStage('transform', transformMs)
      await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_work')
      await failRun(
        conn,
        run,
        transform.code,
        transform.message,
        transform.detail,
      )
      await conn.commit()
      metrics.pipelineRuns.inc({
        trigger_kind: run.trigger_kind,
        outcome: 'failed',
      })

      return {
        ok: false,
        errorCode: transform.code,
        errorMessage: transform.message,
      }
    }

    if (transform.kind === 'waiting') {
      observeStage('transform', transformMs)
      await pauseRun(conn, run, transform)
      await conn.commit()

      const { rows } = await conn.query<PipelineRunWire>(
        'SELECT * FROM api.pipeline_runs WHERE id = $1',
        [run.id],
      )

      return { ok: true, run: rows[0] ?? null }
    }

    observeStage('transform', transformMs)
    await log(conn, run, 'info', 'transform', 'Transform executed.', {
      rowCount: transform.rows.length,
      durationMs: transform.durationMs,
    })

    const finished = await finishExecution(conn, run, config, transform, {
      startedAt,
      materializeMs,
      observeStage,
    })

    await conn.commit()

    if (!finished.ok) {
      metrics.pipelineRuns.inc({
        trigger_kind: run.trigger_kind,
        outcome: 'failed',
      })

      return {
        ok: false,
        errorCode: finished.code,
        errorMessage: finished.message,
      }
    }

    observeStage('total', Date.now() - startedAt)
    metrics.pipelineRuns.inc({
      trigger_kind: run.trigger_kind,
      outcome: 'succeeded',
    })

    return { ok: true, run: finished.run }
  } catch (error) {
    enforceDeadline = false

    if (isWorkspaceBusy(error)) {
      await conn.rollback()

      return {
        ok: false,
        errorCode: 'workspace_busy',
        errorMessage: 'Another pipeline in this workspace is writing.',
      }
    }

    let code = failureCode(error)

    let message = error instanceof Error ? error.message : String(error)

    if (!workStarted) {
      await conn.rollback()

      return { ok: false, errorCode: code, errorMessage: message }
    }

    try {
      await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_work')
      const latest = await loadRun(conn, runId)

      if (latest?.status === 'cancelled') {
        code = 'run_cancelled'
        message = 'Run was cancelled.'
      } else
        await failRunIfRunning(conn, runId, code, message, failedStep(error))
      await conn.commit()
    } catch {
      await conn.rollback()
    }

    observeStage('total', Date.now() - startedAt)

    return { ok: false, errorCode: code, errorMessage: message }
  } finally {
    metrics.pipelineActiveRuns.dec()
    await conn.end()
  }
}

export interface PipelineTrialInput {
  workspaceId: string

  configuration: unknown
  inputVersions: Record<string, string>
  parameters: PipelineRunWire['parameters']
}

export type PipelineTrialReport = PipelineTrialWire

export async function tryPipelineDraft(
  actor: string,
  input: PipelineTrialInput,
  deps: PipelineExecuteDeps,
): Promise<PipelineTrialReport> {
  const logs: TrialLogEntry[] = []
  const conn = await deps.connect()
  const startedAt = Date.now()

  const fail = (
    errorCode: PipelineErrorCode,
    errorMessage: string,
    step?: string,
  ): PipelineTrialReport => ({
    ok: false,
    errorCode,
    errorMessage,
    logs,
    step,
  })

  try {
    await conn.begin()
    await assertMember(conn, input.workspaceId, actor)
    await setActorClaims(conn, actor, input.workspaceId)
    const config = parseConfig(input.configuration)

    const requestErrors = validatePipelineRunRequest(
      config,
      input.parameters,
      input.inputVersions,
    )

    if (requestErrors.length > 0) {
      return fail('invalid_run_request', requestErrors[0].message)
    }

    const run: RunRow = {
      id: randomUuid(),
      workspace_id: input.workspaceId,
      definition_version_id: '',
      trigger_kind: 'manual',
      status: 'running',
      attempt: 1,
      retry_of_run_id: null,
      trigger_occurrence_id: null,
      schedule_id: null,
      input_digest: null,
      parameters: withDefaults(input.configuration, input.parameters),
      input_versions: input.inputVersions,
      actor_user_id: actor,
      actor_credential_id: null,
      version_number: 0,
      configuration: input.configuration,
      definition_name: 'draft',
      trial: logs,
    }

    const materialized = await materializeInputs(conn, run, true)
    await log(conn, run, 'info', 'inputs', 'Inputs read.', {
      inputs: materialized.map((m) => ({ name: m.name, rows: m.rowCount })),
    })
    logs.push(...(await sampleInputs(conn, materialized)))

    const web = newWebCallSession('trial', [], {
      deps: deps.webCalls,
      latestFor: latestResponseFinder(conn),
    })

    const outcome = await withSandbox(conn, deps, (sandbox) =>
      executeSteps(
        conn,
        run,
        config,
        deps.executePython ?? executePythonTransform,
        sandbox,
        undefined,
        deps.plugins,
        { ...externalSteps(deps), web },
      ),
    )

    if (outcome.kind === 'error')
      return fail(
        outcome.code,
        outcome.message,
        // The steps before it have logged their rows; this is the next one.
        nextDataStep(config, logs),
      )

    if (outcome.kind === 'cancelled')
      return fail('run_cancelled', 'The trial was cancelled.')
    const waiting = outcome.kind === 'waiting'

    const report: PipelineTrialReport = {
      ok: true,
      preview: buildResultPreview(waiting ? outcome.proposal : outcome.rows),
      logs,
      durationMs: Date.now() - startedAt,
      wouldWrite: config.output.mode,
    }

    if (waiting)
      report.stoppedAt = { step: outcome.step.name, reason: 'confirm' }

    return report
  } catch (error) {
    return fail(
      error instanceof PipelineStepError ? error.code : 'pipeline_internal',
      error instanceof Error ? error.message : String(error),
    )
  } finally {
    await conn.rollback().catch(() => {})
    await conn.end().catch(() => {})
  }
}

/** The first rows of each input, logged like a step's so an editor can show them. */
async function sampleInputs(
  conn: ExecConnection,
  inputs: MaterializedInput[],
): Promise<TrialLogEntry[]> {
  const entries: TrialLogEntry[] = []

  for (const input of inputs) {
    const { rows } = await conn.query<{ row: SqlResultRow }>(
      `SELECT to_jsonb(t) - '_sb_row_id' - '_sb_row_revision' AS row FROM pg_temp.${quoteIdentifier(input.name)} t ORDER BY "_sb_row_id" LIMIT ${PREVIEW_MAX_ROWS}`,
    )

    const { rows: columns } = await conn.query<{ name: string }>(
      `SELECT attname AS name FROM pg_attribute
        WHERE attrelid = to_regclass($1) AND attnum > 0 AND NOT attisdropped
          AND attname NOT IN ('_sb_row_id', '_sb_row_revision')
        ORDER BY attnum`,
      [`pg_temp.${quoteIdentifier(input.name)}`],
    )

    // jsonb sorts its keys, so the table's own column order is put back.
    const names = columns.map((column) => column.name)

    const sample = buildResultPreview(
      rows.map(({ row }) =>
        Object.fromEntries(names.map((name) => [name, row[name]])),
      ),
    )

    entries.push({
      level: 'info',
      stage: 'input',
      message: `Input ${input.name} read.`,
      detail: {
        name: input.name,
        rowCount: input.rowCount,
        columns: names,
        sample: {
          ...sample,
          columns: names.slice(0, PREVIEW_MAX_COLUMNS),
          rowCount: input.rowCount,
          truncated:
            input.rowCount > rows.length || names.length > PREVIEW_MAX_COLUMNS,
        },
      },
    })
  }

  return entries
}

function nextDataStep(
  config: PipelineConfig,
  logs: TrialLogEntry[],
): string | undefined {
  const done = new Set(
    logs.flatMap((e) => (e.stage === 'step' ? [e.detail?.name] : [])),
  )

  const lastDone = config.steps.reduce(
    (last, step, index) => (done.has(step.name) ? index : last),
    -1,
  )

  return pipelineDataSteps(config).find(
    (step) => config.steps.indexOf(step) > lastDone && !done.has(step.name),
  )?.name
}

export interface PipelineReproduceInput {
  runId: string

  tolerance?: number
}

export interface PipelineReproduceReport {
  ok: boolean
  reproduction?: PipelineReproductionWire
  errorCode?: PipelineErrorCode
  errorMessage?: string
}

const REPRODUCE_COMPARE_ROW_LIMIT = 100_000

interface ReproductionOutcome {
  status: 'matches' | 'differs' | 'failed'
  compared: 'dataset_version' | 'preview' | 'digest' | null
  summary: Partial<PipelineReproductionSummary>
  changes: DiffExample[]
  errorCode: string | null
  errorMessage: string | null
}

export async function reproducePipelineRun(
  actor: string,
  input: PipelineReproduceInput,
  deps: PipelineExecuteDeps,
): Promise<PipelineReproduceReport> {
  const tolerance =
    input.tolerance !== undefined &&
    Number.isFinite(input.tolerance) &&
    input.tolerance >= 0
      ? input.tolerance
      : DEFAULT_REPRODUCE_TOLERANCE

  const startedAt = Date.now()
  const conn = await deps.connect()
  let workspaceId: string | null = null
  let outcome: ReproductionOutcome

  try {
    await conn.begin()
    const run = await loadRun(conn, input.runId)

    if (!run) {
      return {
        ok: false,
        errorCode: 'run_not_found',
        errorMessage: 'Pipeline run not found.',
      }
    }

    await assertMember(conn, run.workspace_id, actor)
    await setActorClaims(conn, actor, run.workspace_id)

    if (run.status !== 'succeeded') {
      return {
        ok: false,
        errorCode: 'run_not_finished',
        errorMessage:
          'Only a run that finished successfully can be reproduced.',
      }
    }

    workspaceId = run.workspace_id
    outcome = await reproduceInScratch(conn, run, deps, tolerance)
  } catch (error) {
    if (!workspaceId) {
      return {
        ok: false,
        errorCode:
          error instanceof PipelineStepError ? error.code : 'pipeline_internal',
        errorMessage: error instanceof Error ? error.message : String(error),
      }
    }

    outcome = {
      status: 'failed',
      compared: null,
      summary: {},
      changes: [],
      errorCode:
        error instanceof PipelineStepError ? error.code : 'pipeline_internal',
      errorMessage: error instanceof Error ? error.message : String(error),
    }
  } finally {
    await conn.rollback().catch(() => {})
    await conn.end().catch(() => {})
  }

  if (!workspaceId) {
    return {
      ok: false,
      errorCode: 'run_not_found',
      errorMessage: 'Pipeline run not found.',
    }
  }

  const keep = await deps.connect()

  try {
    await keep.begin()
    await setActorClaims(keep, actor, workspaceId)

    const { rows } = await keep.query<PipelineReproductionWire>(
      `SELECT * FROM api.record_pipeline_reproduction($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9)`,
      [
        input.runId,
        outcome.status,
        tolerance,
        outcome.compared,
        JSON.stringify(outcome.summary),
        JSON.stringify(outcome.changes),
        outcome.errorCode,
        outcome.errorMessage ? truncate(outcome.errorMessage, 500) : null,
        Date.now() - startedAt,
      ],
    )

    await keep.commit()

    return { ok: true, reproduction: rows[0] }
  } catch (error) {
    await keep.rollback().catch(() => {})

    return {
      ok: false,
      errorCode: 'pipeline_internal',
      errorMessage: error instanceof Error ? error.message : String(error),
    }
  } finally {
    await keep.end().catch(() => {})
  }
}

async function reproduceInScratch(
  conn: ExecConnection,
  source: RunRow,
  deps: PipelineExecuteDeps,
  tolerance: number,
): Promise<ReproductionOutcome> {
  const config = parseConfig(source.configuration)

  const requestErrors = validatePipelineRunRequest(
    config,
    source.parameters,
    source.input_versions,
  )

  if (requestErrors.length > 0) {
    throw new PipelineStepError('invalid_run_request', requestErrors[0].message)
  }

  const { rows: manifestRows } = await conn.query<{ manifest: RunManifest }>(
    `SELECT manifest FROM api.pipeline_run_manifests WHERE run_id = $1`,
    [source.id],
  )

  const manifest: RunManifest | null = manifestRows.at(0)?.manifest ?? null

  const { rows: prompts } = await conn.query<{
    step_id: string
    answer: PipelineJsonObject
  }>(
    `SELECT step_id, answer FROM api.pipeline_run_prompts
      WHERE run_id = $1 AND answer IS NOT NULL`,
    [source.id],
  )

  const answered = new Map(prompts.map((p) => [p.step_id, p.answer]))

  const trialLogs: TrialLogEntry[] = []
  const run: RunRow = { ...source, trial: trialLogs }
  const materialized = await materializeInputs(conn, run, true)
  const inputs: PipelineReproductionSummary['inputs'] = []

  const recordedInputs = new Map(
    manifest?.inputs.map((entry) => [entry.name, entry]),
  )

  inputs.push(
    ...(await Promise.all(
      materialized.map(async (input) => {
        const recorded = recordedInputs.get(input.name)
        const digest = recorded ? await digestInput(conn, input.name) : null

        return {
          name: input.name,
          datasetVersionId: input.datasetVersionId,
          unchanged:
            recorded && digest
              ? recorded.contentDigest === digest.contentDigest
              : null,
        }
      }),
    )),
  )

  const web = newWebCallSession(
    'replay',
    await loadRunResponses(conn, source.id),
    { deps: deps.webCalls },
  )

  const transform = await withSandbox(conn, deps, (sandbox) =>
    executeSteps(
      conn,
      run,
      config,
      deps.executePython ?? executePythonTransform,
      sandbox,
      answered,
      deps.plugins,
      { ...externalSteps(deps), recorded: true, web },
    ),
  )

  if (transform.kind === 'error') {
    return {
      status: 'failed',
      compared: null,
      summary: { inputs },
      changes: [],
      errorCode: transform.code,
      errorMessage: transform.message,
    }
  }

  if (transform.kind !== 'rows') {
    return {
      status: 'failed',
      compared: null,
      summary: { inputs },
      changes: [],
      errorCode: 'run_cancelled',
      errorMessage: 'The re-run stopped before it produced a result.',
    }
  }

  const reproducedRows = rowsForOutput(config.output, transform)
  const reproducedDigest = digestRows(reproducedRows)
  const originalDigest = manifest?.outputs.contentDigest ?? null

  const furtherChecks = (config.moreOutputs ?? [])
    .filter((more) => more.mode !== 'none')
    .map((more, index) => {
      const recorded = manifest?.furtherOutputs?.[index]
      const moreDigest = digestRows(rowsForOutput(more, transform))

      return {
        from: more.from ?? null,
        originalDigest: recorded?.contentDigest ?? null,
        reproducedDigest: moreDigest,
        matches: recorded?.contentDigest === moreDigest,
      }
    })

  const withFurther = (outcome: ReproductionOutcome): ReproductionOutcome => {
    if (furtherChecks.length === 0) return outcome
    const allMatch = furtherChecks.every((check) => check.matches)

    return {
      ...outcome,
      status:
        outcome.status === 'matches' && !allMatch ? 'differs' : outcome.status,
      summary: {
        ...outcome.summary,
        identical: Boolean(outcome.summary.identical) && allMatch,
        furtherOutputs: furtherChecks,
      },
    }
  }

  const base: Partial<PipelineReproductionSummary> = {
    inputs,
    originalDigest,
    reproducedDigest,
    originalRows: manifest?.outputs.rowCount ?? 0,
    reproducedRows: reproducedRows.length,
  }

  if (originalDigest !== null && originalDigest === reproducedDigest) {
    return withFurther({
      status: 'matches',
      compared: 'digest',
      summary: {
        ...base,
        identical: true,
        matchedRows: reproducedRows.length,
        addedRows: 0,
        removedRows: 0,
        changedRows: 0,
        changedCells: 0,
        columnsAdded: [],
        columnsRemoved: [],
        changedColumns: {},
        largestDelta: {},
        truncated: false,
      },
      changes: [],
      errorCode: null,
      errorMessage: null,
    })
  }

  const baseline = await loadReproductionBaseline(
    conn,
    source,
    config,
    manifest,
    reproducedRows,
  )

  if (!baseline) {
    return withFurther({
      status: originalDigest === null ? 'failed' : 'differs',
      compared: originalDigest === null ? null : 'digest',
      summary: {
        ...base,
        identical: false,
        note:
          originalDigest === null
            ? 'This run recorded no result to compare with.'
            : 'The result differs, but the run did not keep its rows, so what changed cannot be shown.',
      },
      changes: [],
      errorCode: originalDigest === null ? 'reproduce_no_baseline' : null,
      errorMessage:
        originalDigest === null
          ? 'This run recorded no result to compare with.'
          : null,
    })
  }

  const diff = diffResultRows(baseline.original, baseline.reproduced, tolerance)
  const { examples, ...counts } = diff

  const summary: Partial<PipelineReproductionSummary> = {
    ...base,
    ...counts,
    originalRows: baseline.originalTotal,
    identical: false,
  }

  if (baseline.note) summary.note = baseline.note

  return withFurther({
    status: diffMatches(diff) ? 'matches' : 'differs',
    compared: baseline.compared,
    summary,
    changes: examples,
    errorCode: null,
    errorMessage: null,
  })
}

async function loadReproductionBaseline(
  conn: ExecConnection,
  source: RunRow,
  config: PipelineConfig,
  manifest: RunManifest | null,
  reproducedRows: SqlResultRow[],
): Promise<{
  compared: 'dataset_version' | 'preview'
  original: SqlResultRow[]
  reproduced: SqlResultRow[]
  originalTotal: number
  note?: string
} | null> {
  const { rows: outputs } = await conn.query<{ dataset_version_id: string }>(
    `SELECT dataset_version_id FROM api.pipeline_run_outputs
      WHERE run_id = $1 ORDER BY created_at LIMIT 1`,
    [source.id],
  )

  const versionId = outputs[0]?.dataset_version_id
  const expectedRows = manifest?.outputs.rowCount ?? null

  if (versionId && reproducedRows.length <= REPRODUCE_COMPARE_ROW_LIMIT) {
    const version = await loadInputVersion(
      conn,
      source.workspace_id,
      versionId,
      true,
    )

    if (version) {
      const fields = await loadSchemaFields(conn, version.schema_version_id)
      const count = await countInputRows(conn, version.id)

      if (
        fields.length > 0 &&
        count <= REPRODUCE_COMPARE_ROW_LIMIT &&
        (expectedRows === null || expectedRows === count)
      ) {
        const columns = fields.map((f) => ({
          slug: f.key,
          logicalType: f.logical_type,
          fieldId: f.field_id,
        }))

        await conn.query('DROP TABLE IF EXISTS pg_temp._sb_reproduce_original')
        await conn.query(buildInputTableDdl('_sb_reproduce_original', columns))
        await materializeInputRows(
          conn,
          '_sb_reproduce_original',
          version,
          columns,
          true,
        )

        const { rows } = await conn.query<{ row: SqlResultRow }>(
          `SELECT row_to_json(t) AS row FROM pg_temp._sb_reproduce_original t ORDER BY "_sb_row_id"`,
        )

        const original = rows.map((entry) => {
          const {
            _sb_row_id: _id,
            _sb_row_revision: _rev,
            ...values
          } = entry.row

          return values
        })

        return {
          compared: 'dataset_version',
          original,
          reproduced: toOutputFieldRows(config, fields, reproducedRows),
          originalTotal: count,
        }
      }
    }
  }

  const preview = readResultPreview(source.result ?? {})

  if (preview && preview.columns.length > 0) {
    const original = preview.rows.map((cells) =>
      Object.fromEntries(preview.columns.map((c, i) => [c, cells[i]])),
    )

    const shown = reproducedRows.slice(0, preview.rows.length)

    return {
      compared: 'preview',
      original,
      reproduced: shown.map((row) =>
        Object.fromEntries(preview.columns.map((c) => [c, row[c] ?? null])),
      ),
      originalTotal: preview.rowCount,
      note: `Compared the first ${preview.rows.length} rows only; the run did not keep its full result.`,
    }
  }

  return null
}

function toOutputFieldRows(
  config: PipelineConfig,
  fields: SchemaFieldRow[],
  rows: SqlResultRow[],
): SqlResultRow[] {
  const mapping = config.output.fieldMapping ?? {}
  const byKey = new Map(fields.map((f) => [f.key, f]))

  return rows.map((row) => {
    const out: SqlResultRow = {}

    for (const [column, raw] of Object.entries(row)) {
      const field = byKey.get(mapping[column] ?? column)

      if (!field) continue

      if (raw === null || raw === undefined) {
        out[field.key] = null
        continue
      }

      const value = coerceValue(field.logical_type, raw)
      out[field.key] = value === COERCE_ERROR ? raw : value
    }

    return out
  })
}

const MAX_PENDING_JSON_CHARS = 262_144

/** A proposal too large to store whole still shows the person its start. */
const PROMPT_ROWS_WHEN_LARGE = 100

export interface PipelineConfirmAnswerInput {
  decision: 'confirm' | 'skip' | 'stop'
  values?: PipelineJsonObject
  reason?: string
}

interface PromptRow {
  id: string
  workspace_id: string
  run_id: string
  step_id: string
  form_schema: PipelineJsonObject
  asked_user_ids: string[]
  answer: PipelineJsonObject | null
  answered_by_user_id: string | null
  answered_at: string | null
  expires_at: string | null
  created_at: string
}

type FinishOutcome =
  | { ok: true; run: PipelineRunWire | null }
  | { ok: false; code: PipelineErrorCode; message: string }

type RunCompletion = {
  actions: Awaited<ReturnType<typeof executePipelineActions>>
  rowCount: number
  resultPreview: ReturnType<typeof buildResultPreview>
  pythonUsage: PythonTransformUsage | undefined
  outputDatasetId: string | null
  outputDatasetVersionId: string | null
  outputLabel: string | null
  durationMs: number
  stageDurationsMs: Record<
    | 'materializeInputs'
    | 'transform'
    | 'outputCommit'
    | 'datasetCommit'
    | 'datasetSnapshot'
    | 'outputOverhead'
    | 'total',
    number
  >
}

async function finishExecution(
  conn: ExecConnection,
  run: RunRow,
  config: PipelineConfig,
  transform: {
    rows: SqlResultRow[]
    durationMs: number
    usage?: PythonTransformUsage
    effectPrevious?: Record<string, SqlResultRow[]>
    webResponses?: RecordedResponse[]
    stepResults?: Record<string, SqlResultRow[]>
  },
  timing: {
    startedAt: number
    materializeMs: number
    observeStage: (stage: PipelineStage, ms: number) => void
  },
): Promise<FinishOutcome> {
  const { startedAt, materializeMs, observeStage } = timing

  await holdWorkspaceWrites(conn, run)
  const outputStarted = Date.now()

  if (!(await isRunRunning(conn, run.id)))
    throw new PipelineStepError('run_cancelled', 'Run was cancelled.')

  const noOutput = {
    ok: true as const,
    datasetId: null,
    datasetVersionId: null,
    label: null,
    commitMs: 0,
    snapshotMs: 0,
  }

  const output =
    config.output.mode === 'none'
      ? noOutput
      : await writeOutput(
          conn,
          run,
          config.output,
          rowsForOutput(config.output, transform),
        )

  const furtherOutputs: FurtherOutput[] = []

  if (output.ok)
    for (const [index, more] of (config.moreOutputs ?? []).entries()) {
      if (more.mode === 'none') continue
      const rows = rowsForOutput(more, transform)

      const written = await writeOutput(conn, run, more, rows, index + 1)

      if (!written.ok) {
        await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_work')
        await reopenWaitingRun(conn, run.id)
        await failRun(conn, run, written.code, written.message)

        return { ok: false, code: written.code, message: written.message }
      }

      furtherOutputs.push({
        index: index + 1,
        from: more.from ?? null,
        rows: rows.length,
        ...written,
      })
      await log(conn, run, 'info', 'output', `Output ${index + 2} recorded.`, {
        datasetId: written.datasetId,
        datasetVersionId: written.datasetVersionId,
        from: more.from ?? null,
        rows: rows.length,
      })
    }

  const outputMs = Date.now() - outputStarted
  observeStage('output_commit', outputMs)

  if (!output.ok) {
    await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_work')
    await reopenWaitingRun(conn, run.id)
    await failRun(conn, run, output.code, output.message)

    return { ok: false, code: output.code, message: output.message }
  }

  await log(
    conn,
    run,
    'info',
    'output',
    config.output.mode === 'none'
      ? 'Analysis completed without a Dataset output.'
      : 'Output Dataset Version recorded.',
    {
      datasetId: output.datasetId,
      datasetVersionId: output.datasetVersionId,
      rows: transform.rows.length,
      durationMs: outputMs,
    },
  )

  await setRunActorClaims(conn, run)

  const actions = pipelineActionSteps(config)

  const allOutputs = [
    {
      datasetId: output.datasetId,
      datasetVersionId: output.datasetVersionId,
      label: output.label,
    },
    ...furtherOutputs.map((more) => ({
      datasetId: more.datasetId,
      datasetVersionId: more.datasetVersionId,
      label: more.label,
    })),
  ]

  const actionResults = await executePipelineActions(
    conn,
    { workspaceId: run.workspace_id, runId: run.id },
    actions,
    {
      parameters: run.parameters,
      previous: transform.rows,
      previousFor: transform.effectPrevious,
      output: {
        datasetId: output.datasetId,
        datasetVersionId: output.datasetVersionId,
        label: output.label,
      },
      outputs: allOutputs,
    },
  )

  for (const action of actions) {
    await log(conn, run, 'info', 'action', `${action.name} completed.`, {
      name: action.name,
      operation: action.operation,
    })
  }

  const completion = {
    actions: actionResults,
    rowCount: transform.rows.length,
    resultPreview: buildResultPreview(transform.rows),

    pythonUsage: transform.usage,
    outputDatasetId: output.datasetId,
    outputDatasetVersionId: output.datasetVersionId,
    outputLabel: output.label,
    furtherOutputs: furtherOutputs.map((more) => ({
      datasetId: more.datasetId,
      datasetVersionId: more.datasetVersionId,
      label: more.label,
      from: more.from,
      rows: more.rows,
    })),
    durationMs: transform.durationMs,
    stageDurationsMs: {
      materializeInputs: materializeMs,
      transform: transform.durationMs,
      outputCommit: outputMs,
      datasetCommit: output.commitMs,
      datasetSnapshot: output.snapshotMs,

      outputOverhead: Math.max(
        0,
        outputMs - output.commitMs - output.snapshotMs,
      ),
      total: Date.now() - startedAt,
    },
  }

  await setRunActorClaims(conn, run)
  await queuePipelineNotifications(conn, run, config, completion, {
    parameters: run.parameters,
    previous: transform.rows,
    previousFor: transform.effectPrevious,
    actions: actionResults,
    output: {
      datasetId: output.datasetId,
      datasetVersionId: output.datasetVersionId,
      label: output.label,
    },
    outputs: allOutputs,
  })
  const finished = await completeRun(conn, run, completion)

  await conn.query('SET LOCAL ROLE NONE')
  await persistRunResponses(conn, run, transform.webResponses ?? [])
  const webResponses = await runManifestResponses(conn, run.id)
  await recordRunManifest(conn, {
    run: {
      ...run,
      configuration: configForWire(config),
      definition_version_id: run.definition_version_id,
    },
    inputNames: config.inputs.map((input) => input.name),

    steps: manifestSteps(config),
    output: {
      mode: config.output.mode,
      datasetId: output.datasetId,
      datasetVersionId: output.datasetVersionId,
      label: output.label,
    },
    furtherOutputs: furtherOutputs.map((more) => ({
      datasetId: more.datasetId,
      datasetVersionId: more.datasetVersionId,
      label: more.label,
      from: more.from,
      rows: manifestJsonRows(
        rowsForOutput(config.moreOutputs?.[more.index - 1], transform),
      ),
    })),
    rows: manifestJsonRows(rowsForOutput(config.output, transform)),
    actions: actions.map((action) => ({
      name: action.name,
      operation: action.operation,
    })),
    responses: webResponses,
    finishedAt: finished?.finished_at
      ? new Date(finished.finished_at).toISOString()
      : null,
  })

  return { ok: true, run: finished }
}

function boundProposal(rows: SqlResultRow[]) {
  if (JSON.stringify(rows).length <= MAX_PENDING_JSON_CHARS) return rows

  return {
    truncated: true,
    rowCount: rows.length,
    columns: rows[0] ? Object.keys(rows[0]) : [],
  }
}

async function pauseRun(
  conn: ExecConnection,
  run: RunRow,
  outcome: Extract<TransformOutcome, { kind: 'waiting' }>,
): Promise<void> {
  await flushLogs(conn, run)

  if (outcome.step.kind === 'remote_job') {
    const job = outcome.job

    const pending = {
      step: outcome.step.name,
      since: new Date().toISOString(),
      previousRows: outcome.previous.length,
      kind: 'remote_job',
      queue: job?.queue ?? outcome.step.remoteJob.queue,
      deadlineAt: job?.deadline_at ?? null,
    }

    const updated = await conn.query<{ id: string }>(
      `UPDATE api.pipeline_runs SET status = 'waiting', result = $2::jsonb
        WHERE id = $1 AND status = 'running' RETURNING id`,
      [run.id, JSON.stringify({ pending })],
    )

    if (updated.rows.length === 0)
      throw new PipelineStepError(
        'run_cancelled',
        'Run was cancelled before it could wait.',
      )

    return
  }

  const confirm = outcome.step.ask
  const hours = confirmExpiryHours(confirm)
  const proposal = boundProposal(outcome.proposal)
  await log(
    conn,
    run,
    'info',
    'confirm',
    `Waiting for a person at step "${outcome.step.name}".`,
    {
      step: outcome.step.name,
      askedUserIds: confirm.askedUserIds,
      expiresHours: hours,
    },
  )

  const pending = {
    step: outcome.step.name,
    since: new Date().toISOString(),
    previousRows: outcome.previous.length,
    proposal,
  }

  await persistRunResponses(conn, run, outcome.webResponses ?? [])

  const updated = await conn.query<{ id: string }>(
    `UPDATE api.pipeline_runs SET status = 'waiting', result = $2::jsonb
      WHERE id = $1 AND status = 'running' RETURNING id`,
    [run.id, JSON.stringify({ pending })],
  )

  if (updated.rows.length === 0)
    throw new PipelineStepError(
      'run_cancelled',
      'Run was cancelled before it could wait.',
    )
  await conn.query(
    `INSERT INTO api.pipeline_run_prompts
       (workspace_id, run_id, step_id, form_schema, asked_user_ids, expires_at)
     VALUES ($1, $2, $3, $4::jsonb, $5::text[], now() + make_interval(hours => $6::int))`,
    [
      run.workspace_id,
      run.id,
      outcome.step.name,
      JSON.stringify({
        title: confirm.question?.trim() || `Check step ${outcome.step.name}`,
        fields: confirm.fields,
        proposal: {
          step: outcome.step.name,
          columns: proposedColumns(outcome.proposal),
          rows: Array.isArray(proposal)
            ? proposal
            : outcome.proposal.slice(0, PROMPT_ROWS_WHEN_LARGE),
          rowCount: outcome.proposal.length,
        },
      }),
      confirm.askedUserIds,
      hours,
    ],
  )
}

async function loadOpenPrompt(
  conn: ExecConnection,
  runId: string,
): Promise<PromptRow | null> {
  const { rows } = await conn.query<PromptRow>(
    `SELECT * FROM api.pipeline_run_prompts
      WHERE run_id = $1 AND answer IS NULL
      ORDER BY created_at DESC LIMIT 1`,
    [runId],
  )

  return rows[0] ?? null
}

async function loadRunWire(
  conn: ExecConnection,
  runId: string,
): Promise<PipelineRunWire | null> {
  const { rows } = await conn.query<PipelineRunWire>(
    'SELECT * FROM api.pipeline_runs WHERE id = $1',
    [runId],
  )

  return rows[0] ?? null
}

async function endWaitingRun(
  conn: ExecConnection,
  run: RunRow,
  status: 'cancelled' | 'failed',
  code: PipelineErrorCode,
  message: string,
  logStage: string,
  logMessage: string,
  detail: SqlResultRow,
): Promise<void> {
  await conn.query(
    `UPDATE api.pipeline_runs SET status = 'running'
      WHERE id = $1 AND status = 'waiting'`,
    [run.id],
  )
  await log(conn, run, 'warning', logStage, logMessage, detail)
  await conn.query(
    `UPDATE api.pipeline_runs
        SET status = $2, finished_at = now(), error_code = $3,
            error_message = $4, result = '{}'::jsonb
      WHERE id = $1 AND status = 'running'`,
    [run.id, status, code, message],
  )
}

async function reopenWaitingRun(
  conn: ExecConnection,
  runId: string,
): Promise<void> {
  await conn.query(
    `UPDATE api.pipeline_runs SET status = 'running'
      WHERE id = $1 AND status = 'waiting'`,
    [runId],
  )
}

type ResumeCheck =
  | { ok: false; report: PipelineExecuteReport }
  | {
      ok: true
      run: RunRow
      prompt: PromptRow
      config: PipelineConfig
      decision: PipelineConfirmAnswerInput
    }

const confirmAnswerSchema = z.object({
  decision: z.enum(['confirm', 'skip', 'stop']),
  values: pipelineJsonObjectSchema.optional(),
})

function refuse(errorCode: PipelineErrorCode, errorMessage: string) {
  return {
    ok: false,
    report: { ok: false, errorCode, errorMessage },
  } satisfies ResumeCheck
}

async function checkResumable(
  conn: ExecConnection,
  actor: string,
  runId: string,
  answer: z.core.util.JSONType | undefined,
): Promise<ResumeCheck> {
  const run = await loadRun(conn, runId)

  if (!run) return refuse('run_not_found', 'Pipeline run not found.')
  await assertMember(conn, run.workspace_id, actor)

  if (run.status !== 'waiting')
    return refuse('run_not_waiting', 'This run is not waiting for a decision.')
  const prompt = await loadOpenPrompt(conn, run.id)

  if (!prompt)
    return refuse(
      'prompt_not_found',
      'No open decision was found for this run.',
    )

  if (!prompt.asked_user_ids.includes(actor))
    return refuse('confirm_not_asked', 'You were not asked to decide this run.')
  const config = parseConfig(run.configuration)
  const step = findPipelineConfirmStep(config, prompt.step_id)

  if (!step)
    return refuse(
      'invalid_configuration',
      'The waiting step is not an ask step in this version.',
    )
  const answerError = validateConfirmAnswer(step.ask, answer)

  if (answerError) return refuse('invalid_answer', answerError)

  const decision = confirmAnswerSchema.parse(answer)

  return { ok: true, run, prompt, config, decision }
}

export async function validatePipelineResume<Value>(
  actor: string,
  runId: string,

  answer: Value,
  deps: PipelineExecuteDeps,
): Promise<
  | { ok: true; workspaceId: string }
  | { ok: false; report: PipelineExecuteReport }
> {
  const decodedAnswer = pipelineJsonValueSchema.safeParse(answer)
  const conn = await deps.connect()

  try {
    await conn.begin()
    const checked = await checkResumable(conn, actor, runId, decodedAnswer.data)

    return checked.ok
      ? { ok: true, workspaceId: checked.run.workspace_id }
      : checked
  } catch (error) {
    return {
      ok: false,
      report: {
        ok: false,
        errorCode:
          error instanceof PipelineStepError ? error.code : 'pipeline_internal',
        errorMessage: error instanceof Error ? error.message : String(error),
      },
    }
  } finally {
    await conn.rollback().catch(() => {})
    await conn.end().catch(() => {})
  }
}

export async function resumePipelineRun<Value>(
  actor: string,
  runId: string,

  answer: Value,
  deps: PipelineExecuteDeps,
): Promise<PipelineExecuteReport> {
  const decodedAnswer = pipelineJsonValueSchema.safeParse(answer)
  const conn = await deps.connect()
  await conn.begin()
  const startedAt = Date.now()
  let workStarted = false

  try {
    const checked = await checkResumable(conn, actor, runId, decodedAnswer.data)

    if (!checked.ok) {
      await conn.rollback()

      return checked.report
    }

    const { run, prompt, config, decision } = checked

    await setRunActorClaims(conn, run)

    const { rows: executionLock } = await conn.query<{ acquired: boolean }>(
      'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS acquired',
      [runId],
    )

    if (executionLock[0]?.acquired === false) {
      await conn.rollback()

      return {
        ok: false,
        errorCode: 'run_not_running',
        errorMessage: 'This run is already executing.',
      }
    }

    if (!(await tryPipelineExecutionLock(conn, run))) {
      await conn.rollback()

      return {
        ok: false,
        errorCode: 'workspace_busy',
        errorMessage: 'Another run of this pipeline is executing.',
      }
    }

    await conn.query('SAVEPOINT sb_pipeline_work')
    workStarted = true

    await setActorClaims(conn, actor, run.workspace_id)

    try {
      await conn.query(
        `SELECT * FROM api.answer_pipeline_run_prompt($1, $2::jsonb)`,
        [prompt.id, JSON.stringify(answer)],
      )
    } catch (error) {
      await conn.rollback()

      const message =
        error instanceof Error ? error.message : 'The decision was rejected.'

      return {
        ok: false,
        errorCode: /expire/i.test(message)
          ? 'prompt_expired'
          : 'invalid_answer',
        errorMessage: message,
      }
    }

    await setRunActorClaims(conn, run)

    const resumed = await conn.query<{ id: string }>(
      `UPDATE api.pipeline_runs SET status = 'running', result = '{}'::jsonb
        WHERE id = $1 AND status = 'waiting' RETURNING id`,
      [run.id],
    )

    if (resumed.rows.length === 0) {
      await conn.rollback()

      return {
        ok: false,
        errorCode: 'run_not_waiting',
        errorMessage: 'This run is no longer waiting for a decision.',
      }
    }

    if (decision.decision === 'stop') {
      await log(conn, run, 'warning', 'stop', 'Run stopped by the decision.', {
        by: actor,
        step: prompt.step_id,
      })
      await conn.query(`SELECT api.cancel_pipeline_run($1, $2)`, [
        run.workspace_id,
        run.id,
      ])
      await conn.commit()
      metrics.pipelineRuns.inc({
        trigger_kind: run.trigger_kind,
        outcome: 'cancelled',
      })

      return { ok: true, run: await loadRunWire(conn, run.id) }
    }

    const materializeStarted = Date.now()
    const materialized = await materializeInputs(conn, run)
    const materializeMs = Date.now() - materializeStarted
    await log(
      conn,
      run,
      'info',
      'inputs',
      'Pinned inputs re-materialized for resumption.',
      {
        inputs: materialized.map((m) => ({ name: m.name, rows: m.rowCount })),
        durationMs: materializeMs,
      },
    )

    const answered =
      (await loadAnsweredPrompts(conn, run.id)) ??
      new Map<string, PipelineJsonObject>()

    answered.set(
      prompt.step_id,
      pipelineJsonObjectSchema.parse(decodedAnswer.data),
    )

    const web = newWebCallSession(
      'live',
      await loadRunResponses(conn, run.id),
      { deps: deps.webCalls },
    )

    const transform = await withSandbox(conn, deps, (sandbox) =>
      executeSteps(
        conn,
        run,
        config,
        deps.executePython ?? executePythonTransform,
        sandbox,
        answered,
        deps.plugins,
        { ...externalSteps(deps), web },
      ),
    )

    if (transform.kind === 'waiting') {
      await pauseRun(conn, run, transform)
      await conn.commit()

      return { ok: true, run: await loadRunWire(conn, run.id) }
    }

    if (transform.kind === 'cancelled') {
      await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_work')
      await conn.commit()

      return {
        ok: false,
        errorCode: 'run_cancelled',
        errorMessage: 'Run was cancelled.',
      }
    }

    if (transform.kind === 'error') {
      await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_work')
      await reopenWaitingRun(conn, run.id)
      await failRun(
        conn,
        run,
        transform.code,
        transform.message,
        transform.detail,
      )
      await conn.commit()
      metrics.pipelineRuns.inc({
        trigger_kind: run.trigger_kind,
        outcome: 'failed',
      })

      return {
        ok: false,
        errorCode: transform.code,
        errorMessage: transform.message,
      }
    }

    const observeStage = (stage: PipelineStage, ms: number) =>
      metrics.pipelineStageDuration.observe({ stage }, ms / 1000)

    const finished = await finishExecution(conn, run, config, transform, {
      startedAt,
      materializeMs,
      observeStage,
    })

    await conn.commit()

    if (!finished.ok) {
      metrics.pipelineRuns.inc({
        trigger_kind: run.trigger_kind,
        outcome: 'failed',
      })

      return {
        ok: false,
        errorCode: finished.code,
        errorMessage: finished.message,
      }
    }

    metrics.pipelineRuns.inc({
      trigger_kind: run.trigger_kind,
      outcome: 'succeeded',
    })

    return { ok: true, run: finished.run }
  } catch (error) {
    if (isWorkspaceBusy(error)) {
      await conn.rollback()

      return {
        ok: false,
        errorCode: 'workspace_busy',
        errorMessage: 'Another pipeline in this workspace is writing.',
      }
    }

    let code = failureCode(error)

    let message = error instanceof Error ? error.message : String(error)

    if (!workStarted) {
      await conn.rollback()

      return { ok: false, errorCode: code, errorMessage: message }
    }

    try {
      await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_work')
      await reopenWaitingRun(conn, runId)
      const latest = await loadRun(conn, runId)

      if (latest?.status === 'cancelled') {
        code = 'run_cancelled'
        message = 'Run was cancelled.'
      } else if (latest?.status === 'running')
        await failRunIfRunning(conn, runId, code, message, failedStep(error))
      await conn.commit()
    } catch {
      await conn.rollback()
    }

    return { ok: false, errorCode: code, errorMessage: message }
  } finally {
    await conn.end()
  }
}

export interface PipelineExpiryReport {
  examined: number
  reasked: number
  stopped: number
  applied: number
  failed: number
}

export async function releaseSettledRunArtefacts(
  deps: PipelineExecuteDeps,
): Promise<{ released: number; kept: number; failed: number }> {
  const conn = await deps.connect()
  const report = { released: 0, kept: 0, failed: 0 }

  try {
    const { rows } = await conn.query<{ id: string; workspace_id: string }>(
      `SELECT r.id, r.workspace_id FROM api.pipeline_runs r
        WHERE r.status IN ('succeeded', 'failed', 'cancelled')
          AND NOT EXISTS (
            SELECT 1 FROM api.pipeline_artefact_releases rel WHERE rel.run_id = r.id
          )
        ORDER BY r.finished_at NULLS LAST
        LIMIT 50`,
    )

    for (const run of rows) {
      const proposed = await conn.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM api.agent_operation_proposals
          WHERE workspace_id = $1 AND provenance->>'runId' = $2`,
        [run.workspace_id, run.id],
      )

      const keep = Number(proposed.rows[0]?.n ?? '0') > 0

      try {
        await releasePythonArtefacts(run.id, keep)
      } catch {
        report.failed += 1
        continue
      }

      await conn.query(
        `INSERT INTO api.pipeline_artefact_releases(run_id, workspace_id, kept)
         VALUES ($1, $2, $3::boolean)
         ON CONFLICT (run_id) DO NOTHING`,
        [run.id, run.workspace_id, keep],
      )

      if (keep) report.kept += 1
      else report.released += 1
    }
  } finally {
    await conn.end().catch(() => {})
  }

  return report
}

const ASKED_AGAIN = 'Nobody answered in time, so the question was asked again.'

async function askedAgain(
  conn: ExecConnection,
  prompt: PromptRow,
): Promise<boolean> {
  const { rows } = await conn.query(
    `SELECT 1 FROM api.pipeline_run_logs
      WHERE run_id = $1 AND stage = 'waiting' AND message = $2
        AND detail->>'promptId' = $3 LIMIT 1`,
    [prompt.run_id, ASKED_AGAIN, prompt.id],
  )

  return rows.length > 0
}

/** Gives the people asked the same time over again, and tells them. */
async function askAgain(
  conn: ExecConnection,
  run: RunRow,
  prompt: PromptRow,
  hours: number,
): Promise<void> {
  await conn.query(
    `UPDATE api.pipeline_run_prompts
        SET expires_at = now() + make_interval(hours => $2::int) WHERE id = $1`,
    [prompt.id, hours],
  )

  await reopenWaitingRun(conn, run.id)
  await log(conn, run, 'warning', 'waiting', ASKED_AGAIN, {
    step: prompt.step_id,
    promptId: prompt.id,
  })
  await conn.query(
    `UPDATE api.pipeline_runs SET status = 'waiting'
      WHERE id = $1 AND status = 'running'`,
    [run.id],
  )

  // The person who started the run may no longer be allowed to remind others.
  await conn.query('SAVEPOINT sb_pipeline_remind')

  try {
    await conn.query('SELECT api.remind_pipeline_run($1, $2)', [
      run.workspace_id,
      run.id,
    ])
  } catch {
    await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_remind')
  }
}

export async function expirePipelinePrompts(
  deps: PipelineExecuteDeps,
  now: Date = new Date(),
): Promise<PipelineExpiryReport> {
  const conn = await deps.connect()

  const report: PipelineExpiryReport = {
    examined: 0,
    reasked: 0,
    stopped: 0,
    applied: 0,
    failed: 0,
  }

  try {
    const { rows: expired } = await conn.query<PromptRow>(
      `SELECT p.* FROM api.pipeline_run_prompts p
         JOIN api.pipeline_runs r ON r.id = p.run_id
        WHERE p.answer IS NULL AND p.expires_at IS NOT NULL
          AND p.expires_at <= $1 AND r.status = 'waiting'
        ORDER BY p.expires_at`,
      [now.toISOString()],
    )

    for (const prompt of expired) {
      report.examined += 1
      await conn.begin()

      try {
        const { rows: current } = await conn.query<{
          answer: PipelineJsonObject | null
          expires_at: string | null
        }>(
          `SELECT answer, expires_at FROM api.pipeline_run_prompts
            WHERE id = $1 FOR UPDATE`,
          [prompt.id],
        )

        if (
          !current[0] ||
          current[0].answer !== null ||
          (current[0].expires_at !== null &&
            new Date(current[0].expires_at) > now)
        ) {
          await conn.rollback()
          continue
        }

        const run = await loadRun(conn, prompt.run_id)

        if (!run || run.status !== 'waiting') {
          await conn.rollback()
          continue
        }

        await setRunActorClaims(conn, run)
        const config = parseConfig(run.configuration)
        const step = findPipelineConfirmStep(config, prompt.step_id)

        const outcome = step ? confirmNoAnswerOutcome(step.ask) : 'fail'

        if (outcome === 'apply' && step) {
          if (!(await tryPipelineExecutionLock(conn, run))) {
            await conn.rollback()
            continue
          }

          run.pendingLogs = []

          await conn.query(
            `UPDATE api.pipeline_runs SET status = 'running', result = '{}'::jsonb
              WHERE id = $1 AND status = 'waiting'`,
            [run.id],
          )
          await log(
            conn,
            run,
            'warning',
            'waiting',
            'Nobody answered before the prompt expired; the proposal is applied and attributed to the pipeline.',
            { step: prompt.step_id },
          )
          await conn.query(
            `DELETE FROM api.pipeline_run_prompts WHERE id = $1`,
            [prompt.id],
          )
          await conn.query('SAVEPOINT sb_pipeline_work')
          const materializeStarted = Date.now()
          await materializeInputs(conn, run)
          const materializeMs = Date.now() - materializeStarted

          const answered =
            (await loadAnsweredPrompts(conn, run.id)) ??
            new Map<string, PipelineJsonObject>()

          answered.set(prompt.step_id, { decision: 'confirm', values: {} })

          const web = newWebCallSession(
            'live',
            await loadRunResponses(conn, run.id),
            { deps: deps.webCalls },
          )

          const transform = await withSandbox(conn, deps, (sandbox) =>
            executeSteps(
              conn,
              run,
              config,
              deps.executePython ?? executePythonTransform,
              sandbox,
              answered,
              deps.plugins,
              { ...externalSteps(deps), web },
            ),
          )

          if (transform.kind === 'rows') {
            const observeStage = (stage: PipelineStage, ms: number) =>
              metrics.pipelineStageDuration.observe({ stage }, ms / 1000)

            const finished = await finishExecution(
              conn,
              run,
              config,
              transform,
              {
                startedAt: Date.now(),
                materializeMs,
                observeStage,
              },
            )

            if (finished.ok) {
              metrics.pipelineRuns.inc({
                trigger_kind: run.trigger_kind,
                outcome: 'succeeded',
              })
            } else {
              metrics.pipelineRuns.inc({
                trigger_kind: run.trigger_kind,
                outcome: 'failed',
              })
            }
          } else if (transform.kind === 'waiting') {
            await pauseRun(conn, run, transform)
          } else if (transform.kind === 'error') {
            await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_work')
            await failRun(
              conn,
              run,
              transform.code,
              transform.message,
              transform.detail,
            )
            metrics.pipelineRuns.inc({
              trigger_kind: run.trigger_kind,
              outcome: 'failed',
            })
          } else {
            await conn.query('ROLLBACK TO SAVEPOINT sb_pipeline_work')
            await failRun(conn, run, 'run_cancelled', 'Run was cancelled.')
            metrics.pipelineRuns.inc({
              trigger_kind: run.trigger_kind,
              outcome: 'cancelled',
            })
          }

          await conn.commit()
          report.applied += 1
          continue
        }

        if (outcome === 'fail') {
          await endWaitingRun(
            conn,
            run,
            'failed',
            'confirm_expired',
            'Nobody answered before the prompt expired.',
            'waiting',
            'Nobody answered before the prompt expired; the run failed.',
            { step: prompt.step_id },
          )
          await conn.query(
            `DELETE FROM api.pipeline_run_prompts WHERE id = $1`,
            [prompt.id],
          )
          await conn.commit()
          report.failed += 1
          continue
        }

        if (step && !(await askedAgain(conn, prompt))) {
          await askAgain(conn, run, prompt, confirmExpiryHours(step.ask))
          await conn.commit()
          report.reasked += 1
          continue
        }

        await endWaitingRun(
          conn,
          run,
          'cancelled',
          'waiting_expired',
          'Nobody answered, also when asked again; run it again to ask once more.',
          'waiting',
          'Nobody answered the second time either, so the run stops.',
          { step: prompt.step_id },
        )
        await conn.query(`DELETE FROM api.pipeline_run_prompts WHERE id = $1`, [
          prompt.id,
        ])
        await conn.commit()
        report.stopped += 1
      } catch (error) {
        logger.warn('pipeline prompt expiry failed', {
          promptId: prompt.id,
          runId: prompt.run_id,
          message: error instanceof Error ? error.message : String(error),
        })
        await conn.rollback().catch(() => {})
      }
    }
  } finally {
    await conn.end()
  }

  return report
}

async function tryPipelineExecutionLock(
  conn: ExecConnection,
  run: RunRow,
): Promise<boolean> {
  const { rows } = await conn.query<{ acquired: boolean }>(
    'SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0)) AS acquired',
    [`pipeline-definition:${run.definition_id ?? run.definition_version_id}`],
  )

  return rows[0]?.acquired !== false
}

const WORKSPACE_WRITE_WAIT = '20s'

class WorkspaceBusyError extends Error {}

function failureCode<Cause>(error: Cause): PipelineErrorCode {
  if (error instanceof PipelineStepError) return error.code

  return error instanceof PipelineEndStepError
    ? 'action_failed'
    : 'pipeline_internal'
}

/** The action or notice that failed, for the run page to mark. */
const failedStep = <Cause>(error: Cause): SqlResultRow =>
  error instanceof PipelineEndStepError ? { step: error.step } : {}

function isWorkspaceBusy<Cause>(error: Cause): boolean {
  if (error instanceof WorkspaceBusyError) return true
  const code = z.object({ code: z.string() }).safeParse(error)

  return (
    code.success && (code.data.code === '55P03' || code.data.code === '40P01')
  )
}

async function holdWorkspaceWrites(
  conn: ExecConnection,
  run: RunRow,
): Promise<void> {
  if (run.trial) return

  try {
    await conn.query(`SELECT set_config('lock_timeout', $1, true)`, [
      WORKSPACE_WRITE_WAIT,
    ])
    await conn.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `pipeline-workspace:${run.workspace_id}`,
    ])
    await conn.query(`SELECT set_config('lock_timeout', '0', true)`)
  } catch (error) {
    if (isWorkspaceBusy(error))
      throw new WorkspaceBusyError('The workspace is busy.')
    throw error
  }

  await flushLogs(conn, run)
}

async function flushLogs(conn: ExecConnection, run: RunRow): Promise<void> {
  const pending = run.pendingLogs

  run.pendingLogs = undefined

  for (const entry of pending ?? [])
    await log(conn, run, entry.level, entry.stage, entry.message, entry.detail)
}

const declaredDefaultsSchema = z.looseObject({
  parameters: z.array(
    z.looseObject({ name: z.string(), default: z.json().optional() }),
  ),
})

/**
 * A run keeps the parameters it was given. A schedule, an event or an API call
 * gives only what it wants to change, and the rest take their defaults.
 */
function withDefaults<Configuration>(
  configuration: Configuration,
  given: RunRow['parameters'],
): RunRow['parameters'] {
  const declared = declaredDefaultsSchema.safeParse(configuration)

  if (!declared.success) return given

  const defaults = declared.data.parameters.flatMap((parameter) =>
    parameter.default === undefined || parameter.default === null
      ? []
      : [[parameter.name, parameter.default]],
  )

  return { ...Object.fromEntries(defaults), ...given }
}

async function loadRun(
  conn: ExecConnection,
  runId: string,
): Promise<RunRow | null> {
  const { rows } = await conn.query<RunRow>(
    `SELECT r.id, r.workspace_id, r.definition_version_id, r.trigger_kind,
            r.status, r.attempt, r.retry_of_run_id, r.trigger_occurrence_id,
            r.schedule_id, r.input_digest,
            r.parameters, r.input_versions, r.result, r.actor_user_id, r.actor_credential_id,
            v.version AS version_number, v.configuration, d.name AS definition_name,
            v.definition_id
       FROM api.pipeline_runs r
       JOIN api.pipeline_definition_versions v ON v.id = r.definition_version_id
       JOIN api.pipeline_definitions d ON d.id = v.definition_id
      WHERE r.id = $1`,
    [runId],
  )

  const run = rows.at(0)

  if (!run) return null

  return {
    ...run,
    parameters: withDefaults(run.configuration, run.parameters),
  }
}

async function assertMember(
  conn: ExecConnection,
  workspaceId: string,
  userId: string,
): Promise<void> {
  const { rows } = await conn.query<{ role: string }>(
    `SELECT m.role FROM api.workspace_memberships m
      WHERE m.workspace_id = $1 AND m.user_id = $2 AND m.suspended_at IS NULL`,
    [workspaceId, userId],
  )

  const role = rows.at(0)?.role

  if (!isWorkspaceWriterRole(role)) {
    throw new PipelineStepError(
      'workspace_membership_required',
      'You are not a workspace writer for the workspace that owns this run.',
    )
  }
}

const executionConfigSchema = z.custom<PipelineConfig>(
  (value) => validatePipelineConfig(value).length === 0,
)

function parseConfig<Value>(raw: Value): PipelineConfig {
  const errors = validatePipelineConfig(raw)

  if (errors.length > 0) {
    throw new PipelineStepError(
      'invalid_configuration',
      `Pipeline configuration is invalid: ${errors[0].message}`,
    )
  }

  return executionConfigSchema.parse(raw)
}

function validateRunRequest(
  config: PipelineConfig,
  run: RunRow,
): string | null {
  const errors = validatePipelineRunRequest(
    config,
    run.parameters,
    run.input_versions,
  )

  return errors.length > 0 ? errors[0].message : null
}

interface MaterializedInput {
  name: string
  datasetVersionId: string
  rowCount: number
}

function shouldEnforceInputRls(run: RunRow): boolean {
  if (run.trial !== undefined || run.trigger_kind === 'manual') return true

  return Boolean(run.actor_user_id && run.actor_user_id !== 'system')
}

async function withAuthenticatedRole<T>(
  conn: ExecConnection,
  fn: () => Promise<T>,
): Promise<T> {
  await conn.query('SAVEPOINT sb_auth_read')

  try {
    await conn.query('SET LOCAL ROLE authenticated')
    const result = await fn()
    await conn.query('SET LOCAL ROLE NONE')
    await conn.query('RELEASE SAVEPOINT sb_auth_read')

    return result
  } catch (error) {
    await conn.query('ROLLBACK TO SAVEPOINT sb_auth_read').catch(() => {})
    await conn.query('RELEASE SAVEPOINT sb_auth_read').catch(() => {})
    throw error
  }
}

async function materializeInputs(
  conn: ExecConnection,
  run: RunRow,
  enforceRls = shouldEnforceInputRls(run),
): Promise<MaterializedInput[]> {
  const config = parseConfig(run.configuration)
  const result: MaterializedInput[] = []

  for (const input of config.inputs) {
    const versionId = run.input_versions[input.name]

    const version = await loadInputVersion(
      conn,
      run.workspace_id,
      versionId,
      enforceRls,
    )

    if (!version) {
      throw new PipelineStepError(
        'input_not_found',
        `Input "${input.name}" references a Dataset Version that is not available in this workspace.`,
      )
    }

    const fields = await loadSchemaFields(conn, version.schema_version_id)

    if (fields.length === 0) {
      throw new PipelineStepError(
        'output_schema_not_found',
        `Input "${input.name}" schema has no active fields.`,
      )
    }

    if (fields.length > INPUT_FIELD_LIMIT) {
      throw new PipelineStepError(
        'input_too_large',
        'Input schema exceeds the field limit.',
      )
    }

    const columnDefs = fields.map((f) => ({
      slug: f.key,
      logicalType: f.logical_type,
      fieldId: f.field_id,
    }))

    await conn.query(
      `DROP TABLE IF EXISTS pg_temp.${quoteIdentifier(input.name)}`,
    )
    await conn.query(buildInputTableDdl(input.name, columnDefs))
    const rowCount = await countInputRows(conn, version.id)

    if (rowCount > INPUT_ROW_LIMIT) {
      throw new PipelineStepError(
        'input_too_large',
        'Input Dataset Version exceeds the row limit.',
      )
    }

    await materializeInputRows(
      conn,
      input.name,
      version,
      columnDefs,
      enforceRls,
    )
    result.push({
      name: input.name,
      datasetVersionId: version.id,
      rowCount,
    })
  }

  return result
}

async function loadInputVersion(
  conn: ExecConnection,
  workspaceId: string,
  versionId: string,
  enforceRls = true,
): Promise<{
  id: string
  schema_version_id: string
  dataset_id: string
} | null> {
  const queryVersion = async () => {
    const { rows } = await conn.query<{
      id: string
      schema_version_id: string
      dataset_id: string
    }>(
      `SELECT id, schema_version_id, dataset_id FROM api.dataset_versions
        WHERE id = $1 AND workspace_id = $2
          AND ($3::boolean OR internal.can_access_object('dataset_version', id, 'view'))`,
      [versionId, workspaceId, !enforceRls],
    )

    return rows[0] ?? null
  }

  return enforceRls ? withAuthenticatedRole(conn, queryVersion) : queryVersion()
}

async function loadSchemaFields(
  conn: ExecConnection,
  schemaVersionId: string,
): Promise<SchemaFieldRow[]> {
  const { rows } = await conn.query<SchemaFieldRow>(
    `SELECT f.field_id, f.key, f.logical_type, f.nullable
       FROM api.dataset_schema_version_fields f
      WHERE f.schema_version_id = $1 AND f.lifecycle = 'active'
      ORDER BY f.display_order, f.key`,
    [schemaVersionId],
  )

  return rows
}

function buildInputTableDdl(
  name: string,
  columns: Array<{ slug: string; logicalType: string }>,
): string {
  const cols = [
    '"_sb_row_id" uuid NOT NULL',
    '"_sb_row_revision" bigint NOT NULL',
    ...columns.map((c) => `"${c.slug}" ${pgTypeFor(c.logicalType)}`),
  ]

  return `CREATE TEMP TABLE ${name} (${cols.join(', ')}) ON COMMIT DROP`
}

function pgTypeFor(logicalType: string): string {
  switch (logicalType) {
    case 'text':
      return 'text'
    case 'integer':
      return 'bigint'
    case 'decimal':
      return 'numeric'
    case 'boolean':
      return 'boolean'
    case 'date':
      return 'date'
    case 'timestamp':
      return 'timestamptz'
    case 'time':
      return 'time'
    case 'duration':
      return 'numeric'
    case 'well':
    case 'person':
      return 'text'
    case 'category':
    case 'reference':
      return 'uuid'
    default:
      return 'text'
  }
}

async function countInputRows(
  conn: ExecConnection,
  versionId: string,
): Promise<number> {
  const { rows } = await conn.query<{ count: string }>(
    `SELECT count(*) FROM api.dataset_version_rows WHERE dataset_version_id = $1`,
    [versionId],
  )

  return Number(rows[0]?.count ?? 0)
}

async function materializeInputRows(
  conn: ExecConnection,
  name: string,
  version: { id: string; schema_version_id: string },
  columns: Array<{ slug: string; logicalType: string; fieldId: string }>,
  enforceRls = true,
): Promise<number> {
  if (columns.length === 0) return 0

  const valueColumn = (logicalType: string): string => {
    switch (logicalType) {
      case 'text':
        return 'text_value'
      case 'integer':
        return 'integer_value'
      case 'decimal':
      case 'duration':
        return 'numeric_value'
      case 'boolean':
        return 'boolean_value'
      case 'date':
        return 'date_value'
      case 'timestamp':
        return 'timestamp_value'
      case 'category':
        return 'category_option_id'
      case 'reference':
        return 'reference_id'
      default:
        return 'text_value'
    }
  }

  const quote = (slug: string) => `"${slug}"`
  const columnSql = columns.map((c) => quote(c.slug)).join(', ')

  const selectSql = columns
    .map(
      (c) =>
        `(ARRAY_AGG(v.${valueColumn(c.logicalType)} ORDER BY v.ordinal) ` +
        `FILTER (WHERE v.field_id = '${c.fieldId}'))[1]::${pgTypeFor(c.logicalType)} AS ${quote(c.slug)}`,
    )
    .join(', ')

  const sql = `
    INSERT INTO ${name} ("_sb_row_id", "_sb_row_revision", ${columnSql})
    SELECT r.row_id, r.revision, ${selectSql}
      FROM api.dataset_version_rows r
      JOIN api.dataset_version_values v
        ON v.dataset_version_id = r.dataset_version_id
       AND v.row_id = r.row_id
       -- DSET-01.2: a flagged value is excluded from the pipeline input.
       AND NOT EXISTS (
         SELECT 1 FROM api.dataset_version_flags f
          WHERE f.dataset_version_id = v.dataset_version_id
            AND f.row_id = v.row_id
            AND f.field_id = v.field_id
       )
     WHERE r.dataset_version_id = $1
       AND ($2::boolean OR internal.can_access_object('dataset_version', r.dataset_version_id, 'view'))
     GROUP BY r.row_id, r.revision
     ORDER BY r.row_id`

  const result = await conn.query(sql, [version.id, !enforceRls])

  return result.rowCount ?? 0
}

type TransformOutcome =
  | {
      kind: 'rows'
      rows: SqlResultRow[]
      durationMs: number

      columns?: SandboxColumn[]

      usage?: PythonTransformUsage

      effectPrevious?: Record<string, SqlResultRow[]>

      webResponses?: RecordedResponse[]

      stepResults?: Record<string, SqlResultRow[]>
    }
  | {
      kind: 'waiting'
      step: PipelineAskStep | PipelineRemoteJobStep

      job?: RemoteJobRow

      previous: SqlResultRow[]

      proposal: SqlResultRow[]
      durationMs: number
      webResponses?: RecordedResponse[]
    }
  | { kind: 'cancelled' }
  | {
      kind: 'error'
      code: PipelineErrorCode
      message: string

      detail?: SqlResultRow
    }

async function withSandbox<T>(
  conn: ExecConnection,
  deps: PipelineExecuteDeps,
  fn: (sandbox: SandboxSession) => Promise<T>,
): Promise<T> {
  const sandbox = new SandboxSession(
    deps.sandbox ?? connectPipelineSandbox,
    async (pid) => {
      await conn.query('SELECT pg_terminate_backend($1)', [pid])
    },
  )

  try {
    return await fn(sandbox)
  } finally {
    await sandbox.close()
  }
}

function manifestSteps(
  config: PipelineConfig,
): Array<{ name: string; language: string; statement: string }> {
  return pipelineDataSteps(config).map((step) => ({
    name: step.name,
    language: stepRuns(step.kind),
    statement:
      step.kind === 'plugin'
        ? JSON.stringify(step.plugin)
        : step.kind === 'remote_job'
          ? JSON.stringify(step.remoteJob)
          : step.kind === 'web_call'
            ? JSON.stringify(step.webCall)
            : step.statement,
  }))
}

async function loadAnsweredPrompts(
  conn: ExecConnection,
  runId: string,
): Promise<Map<string, PipelineJsonObject> | undefined> {
  const { rows } = await conn.query<{
    step_id: string
    answer: PipelineJsonObject
  }>(
    `SELECT step_id, answer FROM api.pipeline_run_prompts
      WHERE run_id = $1 AND answer IS NOT NULL`,
    [runId],
  )

  return rows.length > 0
    ? new Map(rows.map((row) => [row.step_id, row.answer]))
    : undefined
}

async function defaultRemoteJobDeps(): Promise<RemoteJobDeps> {
  return (await import('./pipeline-hpc-deps.server')).realRemoteJobDeps
}

async function defaultLakeStorage(): Promise<Pick<ObjectStorage, 'getStream'>> {
  return (await import('./file-storage')).getObjectStorage()
}

async function executeSteps(
  conn: ExecConnection,
  run: RunRow,
  config: PipelineConfig,
  python: typeof executePythonTransform,
  sandbox: SandboxSession,
  answered?: Map<string, PipelineJsonObject>,
  plugins?: ExtensionRuntimeDeps,
  external: ExternalStepDeps = {},
): Promise<TransformOutcome> {
  const started = Date.now()
  const web = external.web ?? newWebCallSession('live', [])
  let previous: SqlResultRow[] | undefined
  let previousColumns: SandboxColumn[] | undefined

  const skipped = new Set<string>()

  let answerValues: PipelineJsonObject | null = null
  let confirmAnswerDirty = false

  const usages: PythonTransformUsage[] = []

  const recordUsage = (usage: PythonTransformUsage | undefined): void => {
    if (!usage) return
    usages.push(usage)
  }

  const stepResults: Record<string, SqlResultRow[]> = {}

  const effectPrevious: Record<string, SqlResultRow[]> = {}

  const inputRows = async (name: string) => {
    if (!config.inputs.some((input) => input.name === name)) return undefined

    const { rows } = await conn.query<{ row: SqlResultRow }>(
      `SELECT row_to_json(t) AS row FROM pg_temp.${quoteIdentifier(name)} t ORDER BY "_sb_row_id"`,
    )

    return rows.map((entry) => entry.row)
  }

  const runStep = async (
    index: number,
    step: PipelineDataStep,
  ): Promise<TransformOutcome> => {
    if (step.kind === 'plugin') {
      try {
        const actor =
          run.actor_user_id ??
          (
            await conn.query<{ id: string | null }>(
              'SELECT api.current_user_id() AS id',
            )
          ).rows.at(0)?.id

        if (!actor)
          throw new PluginStepError('This run has no person to act as.')

        const result = await runPluginStep(
          {
            workspaceId: run.workspace_id,
            actorUserId: actor,
            step,
            deps: plugins,
          },
          {
            parameters: run.parameters,
            previous,
            inputRows,
            steps: stepResults,
          },
        )

        await log(
          conn,
          run,
          'info',
          'plugin',
          `Plugin step ${index + 1} completed.`,
          { step: step.name, operation: step.plugin.operation },
        )

        return {
          kind: 'rows',
          rows: pythonInputRowsSchema.parse(result.rows),
          durationMs: Date.now() - started,
        }
      } catch (error) {
        return {
          kind: 'error',
          code: 'transform_failed',
          message: `Plugin step ${step.name}: ${
            error instanceof Error ? error.message : String(error)
          }`,
          detail: { step: step.name },
        }
      }
    }

    if (step.kind === 'remote_job') {
      if (run.trial && run.definition_version_id === '') {
        await log(
          conn,
          run,
          'info',
          'remote_job',
          `Remote job step ${index + 1} is not sent in a trial; its rows pass through.`,
          { step: step.name, queue: step.remoteJob.queue },
        )

        return {
          kind: 'rows',
          rows: previous ?? [],
          durationMs: Date.now() - started,
        }
      }

      const remote = external.remote ?? (await defaultRemoteJobDeps())

      try {
        const outcome = await runRemoteJobStep({
          conn,
          run,
          step,
          previous: remoteRowsOf(previous ?? []),
          deps: remote,
          recordedOnly: external.recorded === true,
        })

        if (outcome.kind === 'error')
          return {
            kind: 'error',
            code: 'transform_failed',
            message: outcome.message,
            detail: { step: step.name },
          }

        if (outcome.kind === 'waiting') {
          await log(
            conn,
            run,
            'info',
            'remote_job',
            `Remote job step ${index + 1} is on ${outcome.job.queue}; the run waits for it.`,
            {
              step: step.name,
              queue: outcome.job.queue,
              connection: outcome.job.connection_key,
              jobId: outcome.job.external_job_id,
              limitMinutes: outcome.job.limit_minutes,
            },
          )

          return {
            kind: 'waiting',
            step,
            job: outcome.job,
            previous: previous ?? [],
            proposal: previous ?? [],
            durationMs: Date.now() - started,
          }
        }

        await log(
          conn,
          run,
          'info',
          'remote_job',
          `Remote job step ${index + 1} gave ${outcome.rows.length} rows back.`,
          { step: step.name, rows: outcome.rows.length },
        )

        return {
          kind: 'rows',
          rows: pythonInputRowsSchema.parse(outcome.rows),
          durationMs: Date.now() - started,
        }
      } catch (error) {
        return {
          kind: 'error',
          code: 'transform_failed',
          message: `Remote job step ${step.name}: ${
            error instanceof Error ? error.message : String(error)
          }`,
          detail: { step: step.name },
        }
      }
    }

    if (step.kind === 'web_call') {
      try {
        const result = await runWebCallStep({
          workspaceId: run.workspace_id,
          stepName: step.name,
          call: step.webCall,
          parameters: run.parameters,
          session: web,
          deps: web.deps ?? defaultWebCallDeps(),
        })

        await log(
          conn,
          run,
          'info',
          'web_call',
          `Web call step ${index + 1} completed.`,
          {
            step: step.name,
            method: result.response.method,

            url:
              new URL(result.response.url).origin +
              new URL(result.response.url).pathname,
            status: result.response.status,
            attempts: result.response.attempts,
          },
        )

        return {
          kind: 'rows',
          rows: pythonInputRowsSchema.parse(result.rows),
          durationMs: Date.now() - started,
        }
      } catch (error) {
        return {
          kind: 'error',
          code: 'transform_failed',
          message: `Web call step ${step.name}: ${
            error instanceof WebCallError || error instanceof Error
              ? error.message
              : String(error)
          }`,
          detail: { step: step.name },
        }
      }
    }

    if (step.kind === 'python') {
      const inputs: Record<string, SqlResultRow[]> = {}

      for (const input of config.inputs) {
        const { rows } = await conn.query<{ row: SqlResultRow }>(
          `SELECT row_to_json(t) AS row FROM pg_temp.${quoteIdentifier(input.name)} t ORDER BY "_sb_row_id"`,
        )

        inputs[input.name] = rows.map((entry) => entry.row)
      }

      if (previous) inputs.previous = previous

      if (answerValues) inputs.answer = [answerValues]

      try {
        if (
          config.pythonRuntime &&
          PENDING_RUNTIME.test(config.pythonRuntime)
        ) {
          throw new Error(
            'This pipeline came from a setup file and has no Python runner yet. Open it and save it to pin the runner.',
          )
        }

        const result = await python({
          artefactKey: run.trial ? undefined : run.id,
          statement: step.statement,
          inputs: pythonInputsSchema.parse(inputs),
          parameters: run.parameters,
          runtime: config.pythonRuntime,
          requirements: config.pythonRequirements,
          contract: step.contract,
        })

        await log(
          conn,
          run,
          'info',
          'python',
          `Python step ${index + 1} completed.`,
          {
            step: step.name,
            runtime: result.runtime,
            environment: result.environment
              ? { ...result.environment }
              : undefined,
            logs: result.logs,
          },
        )
        recordUsage(result.usage)

        return {
          kind: 'rows',
          rows: result.rows,
          durationMs: Date.now() - started,
        }
      } catch (error) {
        const failure = error instanceof PipelinePythonError ? error : null

        const message =
          error instanceof Error ? error.message : 'Python execution failed.'

        const detail: PythonFailureDetail = { step: step.name }

        if (failure?.logs.length) detail.logs = failure.logs

        if (failure?.line) detail.line = failure.line

        return {
          kind: 'error',
          code: pythonErrorCode(failure),

          message:
            failure?.line && !/\bline \d+/.test(message)
              ? `${message} (line ${failure.line} of step ${step.name})`
              : message,

          detail,
        }
      }
    }

    if (previous) await materializePrevious(conn, previous, previousColumns)
    else if (READS_PREVIOUS.test(step.statement)) {
      // The first step has no step before it, so it reads the first input.
      const first = config.inputs.at(0)

      if (!first)
        return {
          kind: 'error',
          code: 'transform_failed',
          message: `Step ${step.name} has nothing to read. Add an input, or a step before it.`,
          detail: { step: step.name },
        }

      await conn.query('DROP TABLE IF EXISTS pg_temp.previous')
      await conn.query(
        `CREATE TEMP TABLE previous ON COMMIT DROP AS
           SELECT * FROM pg_temp.${quoteIdentifier(first.name)}`,
      )
      await sandbox.copyTable(conn, 'previous')
    }

    if (step.kind === 'lakehouse') {
      const loaded = await loadLakeTables({
        conn,
        workspaceId: run.workspace_id,
        tables: step.lake.tables,
        storage: external.lakeStorage ?? (await defaultLakeStorage()),
      })

      if (loaded.kind === 'error')
        return {
          kind: 'error',
          code: 'input_not_found',
          message: `Lakehouse step ${step.name}: ${loaded.message}`,
          detail: { step: step.name },
        }

      await Promise.all(
        loaded.tables.map((table) => sandbox.copyTable(conn, table.name)),
      )

      await log(
        conn,
        run,
        'info',
        'lakehouse',
        `Lakehouse step ${index + 1} read ${loaded.tables.length} open tables.`,
        {
          step: step.name,
          tables: loaded.tables.map(({ name, snapshotId, rows }) => ({
            name,
            snapshotId,
            rows,
          })),
        },
      )
    }

    await config.inputs.reduce<Promise<void>>(
      (chain, input) =>
        chain.then(async () => {
          if (!sandbox.has(input.name))
            await sandbox.copyTable(conn, input.name)
        }),
      Promise.resolve(),
    )

    if (previous) await sandbox.copyTable(conn, 'previous')

    if (
      answerValues &&
      (confirmAnswerDirty || !sandbox.has('confirm_answer'))
    ) {
      await sandbox.copyTable(conn, 'confirm_answer')
      confirmAnswerDirty = false
    }

    return executeTransform(run, config, step.statement, sandbox, conn)
  }

  for (const [index, step] of config.steps.entries()) {
    if (skipped.has(step.name)) {
      await log(
        conn,
        run,
        'info',
        'skip',
        `${index + 1}. ${step.name} skipped by the decision.`,
        { step: index + 1, name: step.name },
      )
      continue
    }

    if (step.kind === 'action' || step.kind === 'notify') {
      effectPrevious[step.name] = previous ?? []
      continue
    }

    if (step.kind === 'ask') {
      const shown = previous ?? []
      const recordedDecision = answered?.get(step.name)

      if (!recordedDecision) {
        return {
          kind: 'waiting',
          step,
          previous: shown,
          proposal: shown,
          durationMs: Date.now() - started,
          webResponses: web.collected,
        }
      }

      const decision = confirmAnswerSchema.parse(recordedDecision)

      if (decision.decision === 'skip')
        for (const name of step.ask.skipSteps ?? []) skipped.add(name)

      stepResults[step.name] = shown
      answerValues =
        pipelineJsonObjectSchema.optional().parse(decision.values) ?? {}
      await provisionConfirmAnswer(conn, answerValues)
      confirmAnswerDirty = true
      await log(
        conn,
        run,
        'info',
        'confirm',
        `${index + 1}. ${step.name} answered: ${decision.decision}.`,
        {
          step: index + 1,
          name: step.name,
          decision: decision.decision,
          skipped: [...skipped],
        },
      )
      continue
    }

    if (step.onlyIfRows && previous !== undefined && previous.length === 0) {
      stepResults[step.name] = previous
      await log(
        conn,
        run,
        'info',
        'skip',
        `${index + 1}. ${step.name} skipped: the step before it gave no rows.`,
        { step: index + 1, name: step.name, reason: 'no_rows' },
      )
      continue
    }

    if (!(await isRunRunning(conn, run.id, run.trial !== undefined)))
      return { kind: 'cancelled' }
    const outcome = await runStep(index, step)

    // The run page marks the step that failed by this name.
    if (outcome.kind === 'error')
      return { ...outcome, detail: { ...outcome.detail, step: step.name } }

    if (outcome.kind !== 'rows') return outcome
    let cells = 0

    for (const row of outcome.rows) cells += Object.keys(row).length

    if (outcome.rows.length > INPUT_ROW_LIMIT || cells > RESULT_CELL_LIMIT) {
      return {
        kind: 'error',
        code: 'row_limit_exceeded',
        message: 'Step result exceeds the row or cell limit.',
        detail: { step: step.name },
      }
    }

    previous = outcome.rows

    // A step that gave no rows can't show its columns, so the next step reads
    // the ones it was handed.
    if (outcome.columns || outcome.rows.length > 0)
      previousColumns = outcome.columns
    stepResults[step.name] = outcome.rows
    await log(
      conn,
      run,
      'info',
      'step',
      `${index + 1}. ${step.name} completed.`,
      {
        step: index + 1,
        name: step.name,
        language: stepRuns(step.kind),
        kind: step.kind,
        rowCount: previous.length,
        columns: Object.keys(previous.at(0) ?? {}).slice(0, 100),
        sample: run.trial ? buildResultPreview(previous) : undefined,
      },
    )
  }

  const outcome: Extract<TransformOutcome, { kind: 'rows' }> = {
    kind: 'rows',
    rows: previous ?? [],
    durationMs: Date.now() - started,
    effectPrevious,
    webResponses: web.collected,
    stepResults,
  }

  if (usages.length > 0)
    outcome.usage = {
      inputBytes: Math.max(...usages.map((u) => u.inputBytes)),
      outputBytes: Math.max(...usages.map((u) => u.outputBytes)),
      rows: Math.max(...usages.map((u) => u.rows)),
      cells: Math.max(...usages.map((u) => u.cells)),
    }

  return outcome
}

function pythonErrorCode(error: PipelinePythonError | null): PipelineErrorCode {
  if (error instanceof PipelinePythonError) {
    switch (error.code) {
      case 'input_too_large':
        return 'input_too_large'
      case 'transform_timed_out':
        return 'transform_timed_out'
      case 'output_too_large':
        return 'row_limit_exceeded'
      default:
        return 'transform_failed'
    }
  }

  return 'transform_failed'
}

async function provisionConfirmAnswer(
  conn: ExecConnection,
  values: PipelineJsonObject,
): Promise<void> {
  await conn.query('DROP TABLE IF EXISTS pg_temp.confirm_answer')
  await conn.query(
    'CREATE TEMP TABLE confirm_answer (answer jsonb) ON COMMIT DROP',
  )
  await conn.query(
    'INSERT INTO pg_temp.confirm_answer (answer) VALUES ($1::jsonb)',
    [JSON.stringify(values)],
  )
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`
}

const READS_PREVIOUS = /\bprevious\b/i

async function materializePrevious(
  conn: ExecConnection,
  rows: SqlResultRow[],
  typed?: SandboxColumn[],
): Promise<void> {
  const columns = typed
    ? typed.map((column) => column.name)
    : [...new Set(rows.flatMap((row) => Object.keys(row)))]

  if (
    columns.length > INPUT_FIELD_LIMIT ||
    columns.some((name) => !name || Buffer.byteLength(name) > 63)
  ) {
    throw new PipelineStepError(
      'input_too_large',
      'Previous step has too many columns or an invalid column name.',
    )
  }

  const fields = columns.map((name, index) => {
    if (typed) return `${quoteIdentifier(name)} ${typed[index].type}`

    const values = rows.flatMap((row) =>
      row[name] === null || row[name] === undefined ? [] : [row[name]],
    )

    const type = values.every(
      (value) => numericResultSchema.safeParse(value).success,
    )
      ? 'numeric'
      : values.every((value) => z.boolean().safeParse(value).success)
        ? 'boolean'
        : 'text'

    return `${quoteIdentifier(name)} ${type}`
  })

  await conn.query('DROP TABLE IF EXISTS pg_temp.previous')

  await conn.query(
    `CREATE TEMP TABLE previous (${fields.join(', ')}) ON COMMIT DROP`,
  )

  if (columns.length && rows.length) {
    await conn.query(
      `INSERT INTO pg_temp.previous SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.previous, $1::jsonb)`,
      [JSON.stringify(rows)],
    )
  }
}

async function executeTransform(
  run: RunRow,
  config: PipelineConfig,
  statement: string,
  sandbox: SandboxSession,
  conn: ExecConnection,
): Promise<TransformOutcome> {
  const check = checkTransformStatement(statement)

  if (!check.ok) {
    return {
      kind: 'error',
      code: 'transform_rejected',
      message: check.reason,
    }
  }

  const parameterTypes: Record<string, string> = Object.fromEntries(
    config.parameters.map((p) => [p.name, p.type]),
  )

  const substituted = substituteParameters(
    statement,
    run.parameters,
    parameterTypes,
  )

  if (!substituted.ok) {
    return {
      kind: 'error',
      code: 'transform_rejected',
      message: substituted.reason,
    }
  }

  const wrapped = wrapTransformStatement(substituted.statement)

  const started = Date.now()

  try {
    const result = await sandbox.run<SqlResultRow>(
      wrapped,
      EXECUTION_TIMEOUT_SECONDS,
    )

    const rows = result.rows

    if (rows.length > 100_000) {
      return {
        kind: 'error',
        code: 'row_limit_exceeded',
        message: 'Transform produced more than 100000 rows.',
      }
    }

    for (const row of rows) {
      for (const value of Object.values(row)) {
        const text = z.string().safeParse(value)

        if (text.success && text.data.length > RESULT_CELL_LIMIT) {
          return {
            kind: 'error',
            code: 'row_limit_exceeded',
            message: 'A transformed value exceeds the cell size limit.',
          }
        }
      }
    }

    return {
      kind: 'rows',
      rows,
      columns: result.columns,
      durationMs: Date.now() - started,
    }
  } catch (error) {
    if (error instanceof SandboxUnavailableError) {
      return {
        kind: 'error',
        code: 'pipeline_internal',
        message: error.message,
      }
    }

    const message = error instanceof Error ? error.message : String(error)

    if (
      /statement timeout|terminating connection|connection terminated/i.test(
        message,
      )
    ) {
      return {
        kind: 'error',
        code: 'transform_timed_out',
        message: `Transform exceeded the ${EXECUTION_TIMEOUT_SECONDS}s execution limit.`,
      }
    }

    const hint = /does not exist/i.test(message)
      ? await availableColumnsHint(conn)
      : ''

    return {
      kind: 'error',
      code: 'transform_failed',
      message: `Transform failed: ${truncate(message, 500)}${hint}`,
    }
  }
}

async function availableColumnsHint(conn: ExecConnection): Promise<string> {
  try {
    const { rows } = await conn.query<{ table_name: string; columns: string }>(
      `SELECT c.table_name, string_agg(c.column_name, ', ' ORDER BY c.ordinal_position) AS columns
         FROM information_schema.columns c
        WHERE c.table_schema = pg_my_temp_schema()::regnamespace::text
          AND c.column_name NOT LIKE '\\_sb\\_%'
        GROUP BY c.table_name
        ORDER BY c.table_name`,
    )

    if (rows.length === 0) return ''
    const listing = rows.map((r) => `${r.table_name}(${r.columns})`).join('; ')

    return `. Available: ${truncate(listing, 600)}`
  } catch {
    return ''
  }
}

async function isRunRunning(
  conn: ExecConnection,
  runId: string,
  trial = false,
): Promise<boolean> {
  if (trial) return true

  const { rows } = await conn.query<{ status: string }>(
    `SELECT status FROM api.pipeline_runs WHERE id = $1`,
    [runId],
  )

  return rows[0]?.status === 'running'
}

type FurtherOutput = {
  index: number
  from: string | null
  rows: number
  datasetId: string
  datasetVersionId: string
  label: string
}

function rowsForOutput(
  output: PipelineOutput | undefined,
  transform: {
    rows: SqlResultRow[]
    stepResults?: Record<string, SqlResultRow[]>
  },
): SqlResultRow[] {
  if (!output?.from) return transform.rows

  return transform.stepResults?.[output.from] ?? []
}

function manifestJsonRows(
  rows: SqlResultRow[],
): Array<Record<string, ManifestJson>> {
  return rows.map((row) => pipelineJsonObjectSchema.parse(row))
}

type OutputOutcome =
  | {
      ok: true
      datasetId: string
      datasetVersionId: string
      label: string
      commitMs: number
      snapshotMs: number
    }
  | { ok: false; code: PipelineErrorCode; message: string }

async function writeOutput(
  conn: ExecConnection,
  run: RunRow,
  output: PipelineOutput,
  resultRows: SqlResultRow[],

  slot = 0,
): Promise<OutputOutcome> {
  if (!(await isRunRunning(conn, run.id))) {
    return {
      ok: false,
      code: 'run_cancelled',
      message: 'Run was cancelled before output.',
    }
  }

  await setRunActorClaims(conn, run)

  await conn.query('SET LOCAL ROLE authenticated')
  await conn.query("SET LOCAL search_path = ''")

  let datasetId: string
  let schemaVersionId: string

  if (output.mode === 'create') {
    const created =
      (await findOwnOutputDataset(
        conn,
        run,
        output.schemaVersionId!,
        output.datasetName!,
      )) ??
      (await createDataset(
        conn,
        run.workspace_id,
        output.schemaVersionId!,
        output.datasetName!,
        run.actor_user_id,
      ))

    if (!created) {
      return {
        ok: false,
        code: 'output_schema_not_found',
        message:
          'The output Dataset Schema Version is not available in this workspace.',
      }
    }

    datasetId = created.id
    schemaVersionId = output.schemaVersionId!
  } else {
    const target = await loadOutputDataset(
      conn,
      run.workspace_id,
      output.datasetId!,
    )

    if (!target) {
      return {
        ok: false,
        code: 'output_target_not_found',
        message: 'The output Dataset is not available in this workspace.',
      }
    }

    datasetId = target.id
    schemaVersionId = target.schema_version_id
  }

  const fields = await loadSchemaFields(conn, schemaVersionId)

  if (fields.length === 0) {
    return {
      ok: false,
      code: 'output_schema_not_found',
      message: 'The output schema has no active fields.',
    }
  }

  const mapped = mapOutputRows(output, fields, resultRows)

  if (mapped.kind === 'error') {
    return { ok: false, code: mapped.code, message: mapped.message }
  }

  if (mapped.rows.length > 0) {
    const gate = await conn.query<{ result: ContractGateReport | null }>(
      `SELECT api.check_dataset_contract($1, $2::jsonb, 'pipeline') result`,
      [datasetId, JSON.stringify(mapped.rows)],
    )

    const report = gate.rows[0]?.result

    if (report?.blocked) {
      return {
        ok: false,
        code: 'contract_blocked',
        message: truncate(describeGateBlock(report), 500),
      }
    }
  }

  let commitMs = 0

  if (mapped.rows.length > 0) {
    const BATCH_SIZE = 1000
    const commitStartedAt = Date.now()

    for (let offset = 0; offset < mapped.rows.length; offset += BATCH_SIZE) {
      const chunk = mapped.rows.slice(offset, offset + BATCH_SIZE)
      const expectedRevision = await loadDatasetRevision(conn, datasetId)
      const commitStarted = Date.now()

      const commit = await conn.query<{ result: z.core.util.JSONType }>(
        `SELECT api.commit_dataset_row_batch($1, $2, $3::jsonb, $4) result`,
        [
          datasetId,
          expectedRevision,
          JSON.stringify(chunk),
          `pipeline:${run.id}${slot ? `:o${slot}` : ''}:${Math.floor(offset / BATCH_SIZE)}`,
        ],
      )

      metrics.datasetCommitDuration.observe(
        { size_bucket: sizeBucketFor(chunk.length) },
        (Date.now() - commitStarted) / 1000,
      )
      const commitResult = commit.rows[0]?.result

      const decodedCommit = pipelineJsonObjectSchema.safeParse(commitResult)
      const ok = decodedCommit.success && decodedCommit.data.ok === true

      if (!ok) {
        const detail =
          decodedCommit.success || Array.isArray(commitResult)
            ? JSON.stringify(decodedCommit.data?.errors ?? commitResult)
            : 'Dataset commit was rejected.'

        return {
          ok: false,
          code: 'dataset_commit_failed',
          message: truncate(`Dataset commit rejected: ${detail}`, 500),
        }
      }
    }

    commitMs = Date.now() - commitStartedAt
  }

  const { revision, rowCount: snapshotRowCount } =
    await loadDatasetSnapshotState(conn, datasetId)

  const snapshotStarted = Date.now()

  const snapshot = await conn.query<{ id: string }>(
    `SELECT (api.snapshot_dataset($1, $2, $3)).id AS id`,
    [datasetId, revision, output.datasetLabel],
  )

  const snapshotMs = Date.now() - snapshotStarted
  metrics.datasetSnapshotDuration.observe(
    { size_bucket: sizeBucketFor(snapshotRowCount) },
    snapshotMs / 1000,
  )
  const versionId = snapshot.rows[0]?.id

  if (!versionId) {
    return {
      ok: false,
      code: 'dataset_commit_failed',
      message: 'Output Dataset snapshot failed.',
    }
  }

  await conn.query(
    `SELECT api.record_pipeline_run_output($1, $2, $3, $4, $5)`,
    [run.workspace_id, run.id, datasetId, versionId, output.datasetLabel],
  )

  return {
    ok: true,
    datasetId,
    datasetVersionId: versionId,
    label: output.datasetLabel,
    commitMs,
    snapshotMs,
  }
}

async function findOwnOutputDataset(
  conn: ExecConnection,
  run: RunRow,
  schemaVersionId: string,
  name: string,
): Promise<{ id: string } | null> {
  const { rows: definition } = await conn.query<{ definition_id: string }>(
    `SELECT definition_id FROM api.pipeline_definition_versions WHERE id = $1`,
    [run.definition_version_id],
  )

  const definitionId = definition[0]?.definition_id

  if (!definitionId) return null
  await conn.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
    `pipeline-output:${definitionId}`,
  ])

  const { rows } = await conn.query<{ id: string }>(
    `SELECT d.id
       FROM api.datasets d
      WHERE d.workspace_id = $1
        AND d.schema_version_id = $2
        AND d.name = $3
        AND d.lifecycle = 'active'
        AND EXISTS (
          SELECT 1
            FROM api.pipeline_run_outputs o
            JOIN api.pipeline_runs r ON r.id = o.run_id
            JOIN api.pipeline_definition_versions v
              ON v.id = r.definition_version_id
           WHERE o.dataset_id = d.id AND v.definition_id = $4
        )
      ORDER BY d.created_at
      LIMIT 1`,
    [run.workspace_id, schemaVersionId, name.trim(), definitionId],
  )

  return rows[0] ?? null
}

async function createDataset(
  conn: ExecConnection,
  workspaceId: string,
  schemaVersionId: string,
  name: string,
  actorUserId: string | null,
): Promise<{ id: string } | null> {
  const { rows } = await conn.query<{ id: string }>(
    `INSERT INTO api.datasets(workspace_id, schema_version_id, name, created_by_user_id, created_by_credential_id)
     VALUES ($1, $2, $3, $4, NULL)
     RETURNING id`,
    [workspaceId, schemaVersionId, name.trim(), actorUserId],
  )

  return rows[0] ?? null
}

async function loadOutputDataset(
  conn: ExecConnection,
  workspaceId: string,
  datasetId: string,
): Promise<{ id: string; schema_version_id: string } | null> {
  const { rows } = await conn.query<{ id: string; schema_version_id: string }>(
    `SELECT id, schema_version_id FROM api.datasets
      WHERE id = $1 AND workspace_id = $2 AND lifecycle = 'active'`,
    [datasetId, workspaceId],
  )

  return rows[0] ?? null
}

async function loadDatasetRevision(
  conn: ExecConnection,
  datasetId: string,
): Promise<number> {
  const { rows } = await conn.query<{ revision: string }>(
    `SELECT revision FROM api.datasets WHERE id = $1`,
    [datasetId],
  )

  return Number(rows[0]?.revision ?? 1)
}

async function loadDatasetSnapshotState(
  conn: ExecConnection,
  datasetId: string,
) {
  const { rows } = await conn.query<{ revision: string | null; count: string }>(
    `SELECT (SELECT revision FROM api.datasets WHERE id = $1) AS revision,
            (SELECT count(*) FROM api.dataset_rows WHERE dataset_id = $1) AS count`,
    [datasetId],
  )

  return {
    revision: Number(rows[0]?.revision ?? 1),
    rowCount: Number(rows[0]?.count ?? 0),
  }
}

function mapOutputRows(
  output: PipelineOutput,
  fields: SchemaFieldRow[],
  resultRows: SqlResultRow[],
):
  | {
      kind: 'ok'
      rows: Array<{
        operation: 'create'
        rowId: string
        values: PipelineJsonObject
      }>
    }
  | { kind: 'error'; code: PipelineErrorCode; message: string } {
  const mapping = output.fieldMapping ?? {}
  const slugToField = new Map(fields.map((f) => [f.key, f]))

  const batches: Array<{
    operation: 'create'
    rowId: string
    values: PipelineJsonObject
  }> = []

  for (const source of resultRows) {
    const values: PipelineJsonObject = {}

    for (const [column, raw] of Object.entries(source)) {
      const slug = mapping[column] ?? column
      const field = slugToField.get(slug)

      if (!field) {
        if (INPUT_ROW_COLUMNS.has(column)) continue

        return {
          kind: 'error',
          code: 'output_column_mapping',
          message: `Result column "${column}" does not map to any field of the output schema (use fieldMapping to map it).`,
        }
      }

      if (raw === null || raw === undefined) {
        if (!field.nullable) {
          return {
            kind: 'error',
            code: 'output_value_invalid',
            message: `Output field "${slug}" is required but the transform produced a null value.`,
          }
        }

        values[field.field_id] = null
        continue
      }

      const coerced = coerceValue(field.logical_type, raw)

      if (coerced === COERCE_ERROR) {
        return {
          kind: 'error',
          code: 'output_value_invalid',
          message: `Output field "${slug}" received a value that does not match its ${field.logical_type} type.`,
        }
      }

      values[field.field_id] = coerced
    }

    for (const field of fields) {
      if (!field.nullable && !(field.field_id in values)) {
        const columns = Object.keys(source)

        return {
          kind: 'error',
          code: 'output_column_mapping',
          message: `Output field "${field.key}" is required but the transform result (${columns.join(', ')}) does not produce it.`,
        }
      }
    }

    batches.push({
      operation: 'create',
      rowId: randomUuid(),
      values,
    })
  }

  return { kind: 'ok', rows: batches }
}

// What an input row is, not what it says: `SELECT *` carries these along so an
// action can point at the row, and they are never written to an output.
const INPUT_ROW_COLUMNS = new Set(['_sb_row_id', '_sb_row_revision'])

const COERCE_ERROR = Symbol('coerce-error')

function coerceValue(
  logicalType: string,
  raw: SqlResultValue,
): string | number | boolean | typeof COERCE_ERROR {
  switch (logicalType) {
    case 'text':
      return z.coerce.string().parse(raw)
    case 'integer': {
      const integer = z.number().refine(Number.isInteger).safeParse(raw)

      if (integer.success) return integer.data

      const text = z.string().safeParse(raw)

      if (text.success && /^-?\d+$/.test(text.data.trim())) {
        const n = Number(text.data)

        if (Number.isSafeInteger(n)) return n
      }

      return COERCE_ERROR
    }

    case 'decimal': {
      const decimal = z.number().safeParse(raw)

      if (decimal.success) return decimal.data

      const text = z.string().safeParse(raw)

      if (
        text.success &&
        text.data.trim() !== '' &&
        Number.isFinite(Number(text.data))
      ) {
        return Number(text.data)
      }

      return COERCE_ERROR
    }

    case 'boolean': {
      const value = z.boolean().safeParse(raw)

      return value.success ? value.data : COERCE_ERROR
    }

    case 'date': {
      if (raw instanceof Date) return toDateString(raw)

      const text = z.string().safeParse(raw)

      if (text.success) {
        const date = new Date(text.data)

        if (!Number.isNaN(date.getTime())) return toDateString(date)
      }

      return COERCE_ERROR
    }

    case 'timestamp': {
      if (raw instanceof Date) return raw.toISOString()

      const text = z.string().safeParse(raw)

      if (text.success && !Number.isNaN(Date.parse(text.data))) {
        return new Date(text.data).toISOString()
      }

      return COERCE_ERROR
    }

    case 'time': {
      const text = z.string().safeParse(raw)

      return (text.success && parseTimeOfDay(text.data)) || COERCE_ERROR
    }

    case 'well': {
      const text = z.string().safeParse(raw)

      return (text.success && parseWellPosition(text.data)) || COERCE_ERROR
    }

    case 'person': {
      const text = z.string().safeParse(raw)

      return text.success && text.data.trim() !== ''
        ? text.data.trim()
        : COERCE_ERROR
    }

    case 'duration': {
      const seconds = z.number().safeParse(raw)

      if (seconds.success) return parseDuration(seconds.data) ?? COERCE_ERROR

      const text = z.string().safeParse(raw)

      if (text.success) {
        const trimmed = text.data.trim()
        const numeric = trimmed !== '' && Number.isFinite(Number(trimmed))

        return (
          parseDuration(numeric ? Number(trimmed) : trimmed) ?? COERCE_ERROR
        )
      }

      const interval = z
        .looseObject({
          days: z.number().optional(),
          hours: z.number().optional(),
          minutes: z.number().optional(),
          seconds: z.number().optional(),
          milliseconds: z.number().optional(),
        })
        .safeParse(raw)

      if (interval.success) {
        const { days = 0, hours = 0, minutes = 0 } = interval.data
        const { seconds: secs = 0, milliseconds = 0 } = interval.data

        return (
          parseDuration(
            days * 86_400 +
              hours * 3_600 +
              minutes * 60 +
              secs +
              milliseconds / 1000,
          ) ?? COERCE_ERROR
        )
      }

      return COERCE_ERROR
    }

    case 'category':
    case 'reference': {
      const text = z.coerce.string().parse(raw)

      return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        text,
      )
        ? text
        : COERCE_ERROR
    }

    default:
      return z.coerce.string().parse(raw)
  }
}

function toDateString(date: Date): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')

  return `${y}-${m}-${d}`
}

function randomUuid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0
    const v = c === 'x' ? r : (r & 0x3) | 0x8

    return v.toString(16)
  })
}

async function completeRun(
  conn: ExecConnection,
  run: RunRow,
  result: RunCompletion,
): Promise<PipelineRunWire | null> {
  const { rows } = await conn.query<PipelineRunWire>(
    `SELECT * FROM api.complete_pipeline_run($1, $2, $3::jsonb)`,
    [run.workspace_id, run.id, JSON.stringify(result)],
  )

  return rows.at(0) ?? null
}

async function failRun(
  conn: ExecConnection,
  run: RunRow,
  code: PipelineErrorCode,
  message: string,
  detail: SqlResultRow = {},
): Promise<void> {
  await conn.query(
    `SELECT api.append_pipeline_run_log($1, $2, 'error', 'failure', $3, $4::jsonb)`,
    [
      run.workspace_id,
      run.id,
      truncate(message, 2000),
      JSON.stringify({ ...detail, code }),
    ],
  )
  await conn.query(`SELECT api.fail_pipeline_run($1, $2, $3, $4)`, [
    run.workspace_id,
    run.id,
    code,
    truncate(message, 2000),
  ])
}

export async function failStuckPipelineRun(
  deps: PipelineExecuteDeps,
  runId: string,
  code: string,
  message: string,
): Promise<void> {
  const conn = await deps.connect()

  try {
    await conn.begin()
    await failRunIfRunning(conn, runId, code, message)
    await conn.commit()
  } catch {
    await conn.rollback().catch(() => {})
  } finally {
    await conn.end().catch(() => {})
  }
}

async function failRunIfRunning(
  conn: ExecConnection,
  runId: string,
  code: string,
  message: string,
  detail: SqlResultRow = {},
): Promise<void> {
  const run = await loadRun(conn, runId)

  if (!run || run.status !== 'running') return

  try {
    await setRunActorClaims(conn, run)
  } catch {
    return
  }

  try {
    await conn.query(
      `SELECT api.append_pipeline_run_log($1, $2, 'error', 'failure', $3, $4::jsonb)`,
      [
        run.workspace_id,
        run.id,
        truncate(message, 2000),
        JSON.stringify({ ...detail, code }),
      ],
    )
  } catch {
    // best effort
  }

  await conn.query(`SELECT api.fail_pipeline_run($1, $2, $3, $4)`, [
    run.workspace_id,
    run.id,
    code,
    truncate(message, 2000),
  ])
}

const trialStepDetailSchema = z.object({
  name: z.string().optional(),
  rowCount: z.number().optional(),
  columns: z.array(z.string()).optional(),
  sample: z.custom<ResultPreview>().optional(),
})

async function log(
  conn: ExecConnection,
  run: RunRow,
  level: 'info' | 'warning' | 'error',
  stage: string,
  message: string,
  detail: SqlResultRow = {},
): Promise<void> {
  if (run.trial) {
    const entry: TrialLogEntry = {
      level,
      stage,
      message: truncate(message, 2000),
    }

    if (stage === 'step') {
      const facts = trialStepDetailSchema.safeParse(detail)

      entry.detail = facts.success ? facts.data : {}
    }

    run.trial.push(entry)

    return
  }

  if (run.pendingLogs) {
    run.pendingLogs.push({ level, stage, message, detail })

    return
  }

  await conn.query(
    `SELECT api.append_pipeline_run_log($1, $2, $3, $4, $5, $6::jsonb)`,
    [
      run.workspace_id,
      run.id,
      level,
      stage,
      truncate(message, 2000),
      JSON.stringify(detail),
    ],
  )
}

async function setActorClaims(
  conn: ExecConnection,
  userId: string | null,
  workspaceId: string,
): Promise<void> {
  await conn.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
    JSON.stringify({
      role: 'authenticated',
      sub: userId,
      workspace_id: workspaceId,
    }),
  ])
}

async function setRunActorClaims(
  conn: ExecConnection,
  run: RunRow,
): Promise<void> {
  await setActorClaims(conn, run.actor_user_id, run.workspace_id)
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}…` : value
}
