/**
 * Pipelines: list them, trigger and watch runs, read logs and outputs, and save
 * a Python step from a local file or notebook as a draft version.
 *
 * Reads need `pipelines:read`. Saving a draft needs `pipelines:write` and a
 * personal token (the database refuses a service credential). A draft is not
 * runnable until a person publishes it.
 */
import type { HttpTransport } from '../http.js'

type Row = Record<string, any>
type Params = Record<string, string | number | undefined>

export type PipelineRunStatus =
  'running' | 'waiting' | 'succeeded' | 'failed' | 'cancelled'

const SETTLED: PipelineRunStatus[] = ['succeeded', 'failed', 'cancelled']

export interface PipelineTriggerResult {
  runId: string
  /** `running` when the run is still going; `failed` still returns a runId. */
  status: string
}

export interface PipelineStepSource {
  /** The Python source. It must define `transform(inputs, parameters)`. */
  code: string
  /** A named step in `steps`; omit to replace the main transform. */
  step?: string
  /** Pinned `name==version` lines, replacing the pipeline's requirements. */
  requirements?: string[]
  /** The runner's runtime pin (from `/api/pipelines/runtime`) for a pipeline that has none yet. */
  pythonRuntime?: string
}

export interface VersionFileProblem {
  /** 1-based. */
  line: number
  column: number
  length: number
  message: string
}

/** A version file the server could not read; `problems` are the ones the editor marks. */
export class VersionFileError extends Error {
  constructor(public readonly problems: VersionFileProblem[]) {
    const first = problems[0]
    super(
      first
        ? `line ${first.line}, column ${first.column}: ${first.message}`
        : 'The file is not valid.',
    )
    this.name = 'VersionFileError'
  }
}

/** `.ipynb` JSON to Python: code cells in order, magics and shell lines commented out. */
export function notebookToPython(notebook: unknown): string {
  const cells = (notebook as { cells?: unknown })?.cells
  if (!Array.isArray(cells)) {
    throw new Error('Not a notebook: it has no cells.')
  }
  const chunks: string[] = []
  for (const cell of cells as Row[]) {
    if (cell?.cell_type !== 'code') continue
    const source: string = Array.isArray(cell.source)
      ? cell.source.join('')
      : String(cell.source ?? '')
    const lines = source
      .split('\n')
      .map((line) => (/^\s*[%!]/.test(line) ? `# ${line}` : line))
    const text = lines.join('\n').trimEnd()
    if (text) chunks.push(text)
  }
  return chunks.join('\n\n') + '\n'
}

/**
 * Return `configuration` with one Python step's code (and optionally its
 * requirements and runtime pin) replaced. Pure: nothing is sent.
 */
export function checkStepSource(code: string): void {
  if (!code.trim()) throw new Error('The step source is empty.')
  if (!/\bdef\s+transform\s*\(/.test(code)) {
    throw new Error('The source must define transform(inputs, parameters).')
  }
}

export function applyStepSource(
  configuration: Row,
  source: PipelineStepSource,
): Row {
  checkStepSource(source.code)
  const next: Row = structuredClone(configuration)
  // Without a step name, the first SQL or Python step takes the code; a
  // pipeline with none gets an `analysis` step.
  const steps: Row[] = Array.isArray(next.steps) ? next.steps : []
  const index = steps.findIndex((entry) =>
    source.step === undefined
      ? entry.kind === 'sql' || entry.kind === 'python'
      : entry.name === source.step,
  )
  if (index < 0) {
    if (source.step !== undefined) {
      throw new Error(`The pipeline has no step named "${source.step}".`)
    }
    steps.unshift({ name: 'analysis', kind: 'python', statement: source.code })
  } else {
    if (steps[index].kind !== 'sql' && steps[index].kind !== 'python') {
      throw new Error(`The step "${steps[index].name}" holds no code.`)
    }
    steps[index] = { ...steps[index], kind: 'python', statement: source.code }
  }
  next.steps = steps
  if (source.requirements !== undefined) {
    next.pythonRequirements = source.requirements
  }
  if (!next.pythonRuntime) {
    if (!source.pythonRuntime) {
      throw new Error(
        'This pipeline has no Python runtime pinned yet; pass pythonRuntime (see GET /api/pipelines/runtime).',
      )
    }
    next.pythonRuntime = source.pythonRuntime
  } else if (source.pythonRuntime) {
    next.pythonRuntime = source.pythonRuntime
  }
  return next
}

export class PipelinesResource {
  constructor(private transport: HttpTransport) {}

  async list(options?: { params?: Params }): Promise<Row[]> {
    return this.transport.get('/api/db/pipeline_definitions', {
      params: { order: 'key.asc', ...options?.params },
    })
  }

  /** A pipeline by `id`, display id (`PL-0021`), or `key` when a workspace has more than one. */
  async get(idOrKey: string): Promise<Row | null> {
    const column = /^[0-9a-f-]{36}$/i.test(idOrKey)
      ? 'id'
      : /^PL-\d+$/i.test(idOrKey)
        ? 'display_id'
        : 'key'
    const value = column === 'display_id' ? idOrKey.toUpperCase() : idOrKey
    const rows: Row[] = await this.transport.get(
      '/api/db/pipeline_definitions',
      {
        params: { [column]: `eq.${value}`, limit: 1 },
      },
    )
    return rows[0] ?? null
  }

  async versions(definitionId: string): Promise<Row[]> {
    return this.transport.get('/api/db/pipeline_definition_versions', {
      params: { definition_id: `eq.${definitionId}`, order: 'version.desc' },
    })
  }

  async runs(options?: {
    definitionVersionId?: string
    status?: PipelineRunStatus
    limit?: number
  }): Promise<Row[]> {
    return this.transport.get('/api/db/pipeline_runs', {
      params: {
        order: 'started_at.desc',
        limit: options?.limit ?? 50,
        definition_version_id: options?.definitionVersionId
          ? `eq.${options.definitionVersionId}`
          : undefined,
        status: options?.status ? `eq.${options.status}` : undefined,
      },
    })
  }

  async getRun(runId: string): Promise<Row | null> {
    const rows: Row[] = await this.transport.get('/api/db/pipeline_runs', {
      params: { id: `eq.${runId}`, limit: 1 },
    })
    return rows[0] ?? null
  }

  /** Ordered log entries; a Python step's carry `detail.logs` and `detail.line`. */
  async runLogs(runId: string): Promise<Row[]> {
    return this.transport.get('/api/db/pipeline_run_logs', {
      params: { run_id: `eq.${runId}`, order: 'sequence.asc' },
    })
  }

  async runOutputs(runId: string): Promise<Row[]> {
    return this.transport.get('/api/db/pipeline_run_outputs', {
      params: { run_id: `eq.${runId}`, order: 'created_at.asc' },
    })
  }

  /**
   * Start a run of the pipeline's published version through its webhook.
   *
   * `webhookToken` is the pipeline's own secret (shown once when the webhook is
   * enabled in the app), not your API credential. Repeating a call with the same
   * `idempotencyKey` and inputs returns the same run instead of starting another.
   */
  async trigger(params: {
    definitionId: string
    webhookToken: string
    idempotencyKey: string
    parameters?: Record<string, unknown>
    inputVersions?: Record<string, string>
  }): Promise<PipelineTriggerResult> {
    const jsonBody: Record<string, unknown> = {}
    if (params.parameters !== undefined) jsonBody.parameters = params.parameters
    if (params.inputVersions !== undefined) {
      jsonBody.inputVersions = params.inputVersions
    }
    const { body } = await this.transport.sendWithBearer(
      'POST',
      `/api/pipelines/webhook/${params.definitionId}`,
      params.webhookToken,
      { jsonBody, headers: { 'Idempotency-Key': params.idempotencyKey } },
    )
    return body as PipelineTriggerResult
  }

  /** Poll until the run settles (or `timeoutMs` passes) and return its row. */
  async waitForRun(
    runId: string,
    options?: { timeoutMs?: number; intervalMs?: number },
  ): Promise<Row> {
    const deadline = Date.now() + (options?.timeoutMs ?? 300_000)
    const interval = options?.intervalMs ?? 2_000
    for (;;) {
      const run = await this.getRun(runId)
      if (!run) throw new Error(`Run ${runId} was not found.`)
      if (SETTLED.includes(run.status)) return run
      if (Date.now() + interval > deadline) {
        throw new Error(`Run ${runId} is still ${run.status}.`)
      }
      await new Promise((resolve) => setTimeout(resolve, interval))
    }
  }

  /** Make an empty pipeline. Give it steps with `pushVersionFile` or `createDraft`. */
  async create(params: {
    workspaceId: string
    key: string
    name: string
    description?: string
  }): Promise<Row> {
    // A lab action, reached through the generic RPC path rather than a dedicated wrapper.
    const rpc = 'create_pipeline_definition'
    return this.transport.post(`/api/db/rpc/${rpc}`, {
      jsonBody: {
        p_workspace_id: params.workspaceId,
        p_key: params.key,
        p_name: params.name,
        ...(params.description ? { p_description: params.description } : {}),
      },
    })
  }

  async createDraft(params: {
    workspaceId: string
    definitionId: string
    configuration: Row
  }): Promise<Row> {
    return this.transport.post(
      '/api/db/rpc/create_pipeline_definition_version',
      {
        jsonBody: {
          p_workspace_id: params.workspaceId,
          p_definition_id: params.definitionId,
          p_configuration: params.configuration,
        },
      },
    )
  }

  async saveDraft(params: {
    workspaceId: string
    versionId: string
    expectedRevision: number | string
    configuration: Row
  }): Promise<Row> {
    return this.transport.post(
      '/api/db/rpc/update_pipeline_definition_version_draft',
      {
        jsonBody: {
          p_workspace_id: params.workspaceId,
          p_version_id: params.versionId,
          p_expected_revision: params.expectedRevision,
          p_configuration: params.configuration,
        },
      },
    )
  }

  /**
   * Say that the version file was just pushed into this draft: who, when, and
   * the commit it came from. Changes nothing else and never publishes.
   * `pushVersionFile` calls it.
   */
  async recordVersionPush(params: {
    workspaceId: string
    versionId: string
    commit?: string
  }): Promise<Row> {
    return this.transport.post('/api/db/rpc/record_pipeline_version_push', {
      jsonBody: {
        p_workspace_id: params.workspaceId,
        p_version_id: params.versionId,
        ...(params.commit ? { p_commit: params.commit } : {}),
      },
    })
  }

  /**
   * Put local Python (a script's text, or a notebook via `notebookToPython`) into
   * a pipeline step as a draft. It updates the open draft if there is one,
   * otherwise starts a new draft from the latest version. Nothing is published.
   */
  async syncStep(params: {
    workspaceId: string
    definitionId: string
    source: PipelineStepSource
  }): Promise<{ version: Row; created: boolean }> {
    checkStepSource(params.source.code)
    const versions = await this.versions(params.definitionId)
    const draft = versions.find((entry) => entry.lifecycle === 'draft')
    const base = draft ?? versions[0]
    if (!base) throw new Error('The pipeline has no version to start from.')
    const configuration = applyStepSource(base.configuration, params.source)
    if (draft) {
      const version = await this.saveDraft({
        workspaceId: params.workspaceId,
        versionId: draft.id,
        expectedRevision: draft.revision,
        configuration,
      })
      return { version, created: false }
    }
    const version = await this.createDraft({
      workspaceId: params.workspaceId,
      definitionId: params.definitionId,
      configuration,
    })
    return { version, created: true }
  }

  // -- The version file (Advanced mode) --------------------------------------

  /** The workspace's reusable parameter sets (`include:` in a version file names them by key). */
  async parameterSets(): Promise<Row[]> {
    return this.transport.get('/api/db/pipeline_parameter_sets', {
      params: { order: 'key.asc' },
    })
  }

  /** The ids of the datasets a version file calls by number, such as `DS-0298`. */
  private async datasetsByNumber(
    text: string,
  ): Promise<Record<string, string>> {
    const numbers = [
      ...new Set(
        [...text.matchAll(/\bdataset(?:_id)?:\s*["']?([A-Z]+-\d+)/gi)].map(
          (match) => match[1].toUpperCase(),
        ),
      ),
    ]
    if (!numbers.length) return {}
    const rows: Row[] = await this.transport.get('/api/db/datasets', {
      params: {
        display_id: `in.(${numbers.join(',')})`,
        select: 'id,display_id',
      },
    })
    return Object.fromEntries(rows.map((row) => [row.display_id, row.id]))
  }

  /**
   * Check a version file on the server. Saves nothing. Answers
   * `{ ok, configuration, startRules, problems, lineCount }`, each problem with its line and column.
   */
  async readVersionFile(
    text: string,
    options?: {
      pipeline?: string[]
      pythonRuntime?: string
      sets?: Record<string, Row[]>
      /** The dataset numbers it uses (`DS-0298`), to their ids. */
      datasets?: Record<string, string>
    },
  ): Promise<{
    ok: boolean
    configuration: Row | null
    startRules: Row | null
    problems: VersionFileProblem[]
    lineCount: number
  }> {
    const jsonBody: Record<string, unknown> = { text }
    if (options?.pipeline?.length) jsonBody.pipeline = options.pipeline
    if (options?.pythonRuntime) jsonBody.pythonRuntime = options.pythonRuntime
    if (options?.sets && Object.keys(options.sets).length)
      jsonBody.sets = options.sets
    if (options?.datasets && Object.keys(options.datasets).length)
      jsonBody.datasets = options.datasets
    return this.transport.post('/api/pipelines/version-file', { jsonBody })
  }

  /** Replace the rules across a pipeline's starts (hours, new rows, waiting, missed runs); `{}` clears them. */
  async setStartRules(params: {
    workspaceId: string
    definitionId: string
    rules: Row
  }): Promise<Row> {
    // A lab action, reached through the generic RPC path rather than a dedicated wrapper.
    const name = 'set_pipeline_start_rules'
    return this.transport.post(`/api/db/rpc/${name}`, {
      jsonBody: {
        p_workspace_id: params.workspaceId,
        p_definition_id: params.definitionId,
        p_rules: params.rules,
      },
    })
  }

  /** A stored version written out as its version file (YAML text). */
  async writeVersionFile(
    configuration: Row,
    options: {
      pipeline: string
      version?: number
      title?: string
      startRules?: Row
    },
  ): Promise<string> {
    const jsonBody: Record<string, unknown> = {
      configuration,
      pipeline: options.pipeline,
    }
    if (options.version !== undefined) jsonBody.version = options.version
    if (options.title) jsonBody.title = options.title
    if (options.startRules) jsonBody.startRules = options.startRules
    const result = await this.transport.post('/api/pipelines/version-file', {
      jsonBody,
    })
    return result.text
  }

  /** The open draft (or latest version, or `version`) of a pipeline as its version file. */
  async pullVersionFile(
    idOrKey: string,
    options?: { version?: number },
  ): Promise<string> {
    const definition = await this.get(idOrKey)
    if (!definition) throw new Error(`No pipeline is called ${idOrKey}.`)
    const versions = await this.versions(definition.id)
    const row =
      options?.version !== undefined
        ? versions.find((entry) => entry.version === options.version)
        : (versions.find((entry) => entry.lifecycle === 'draft') ?? versions[0])
    if (!row) throw new Error('The pipeline has no version to write out.')
    return this.writeVersionFile(row.configuration, {
      pipeline: definition.display_id ?? definition.key,
      version: row.version,
      title: definition.name,
      startRules: definition.start_rules ?? undefined,
    })
  }

  /**
   * Save a version file as a draft of an Advanced or new, empty pipeline. Updates the open draft,
   * or starts one. A file with a mistake throws `VersionFileError` and saves
   * nothing. Nothing is published. The push is recorded on the draft (who, when,
   * and `options.commit` if given) with `recordVersionPush`.
   */
  async pushVersionFile(
    idOrKey: string,
    text: string,
    options: { commit?: string } = {},
  ): Promise<{ version: Row; created: boolean }> {
    const definition = await this.get(idOrKey)
    if (!definition) throw new Error(`No pipeline is called ${idOrKey}.`)
    const versions = await this.versions(definition.id)
    const draft = versions.find((entry) => entry.lifecycle === 'draft')
    const base = draft ?? versions[0]
    if (base && base.configuration?.mode !== 'advanced') {
      throw new Error(
        'This pipeline is not Advanced. Convert it in the app first (the ⋯ menu), then push.',
      )
    }
    const result = await this.readVersionFile(text, {
      pipeline: [definition.display_id, definition.key].filter(Boolean),
      pythonRuntime: base?.configuration.pythonRuntime,
      sets: Object.fromEntries(
        (await this.parameterSets()).map((row) => [row.key, row.parameters]),
      ),
      datasets: await this.datasetsByNumber(text),
    })
    if (!result.ok || !result.configuration) {
      throw new VersionFileError(result.problems)
    }
    const version = draft
      ? await this.saveDraft({
          workspaceId: definition.workspace_id,
          versionId: draft.id,
          expectedRevision: draft.revision,
          configuration: result.configuration,
        })
      : await this.createDraft({
          workspaceId: definition.workspace_id,
          definitionId: definition.id,
          configuration: result.configuration,
        })
    if (version?.id) {
      await this.recordVersionPush({
        workspaceId: definition.workspace_id,
        versionId: version.id,
        commit: options.commit,
      })
    }
    if (
      result.startRules &&
      JSON.stringify(result.startRules) !==
        JSON.stringify(definition.start_rules)
    ) {
      await this.setStartRules({
        workspaceId: definition.workspace_id,
        definitionId: definition.id,
        rules: result.startRules,
      })
    }
    return { version, created: !draft }
  }
}
