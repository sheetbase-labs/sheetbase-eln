import { z } from 'zod'

import {
  executePythonTransform,
  PipelinePythonError,
  pythonInputsSchema,
  pythonInputRowSchema,
} from '../pipeline-python.server'
import type {
  PythonInputRow,
  PythonTransformInput,
} from '../pipeline-python.server'
import type { RecordSnapshot } from './hook-answers'
import { extensionAuditIdentity } from './contract'
import { findCallable, PLACE_RECORD_ID } from './callables'
import type { CallableItem } from './callables'
import { parseExtensionManifest } from './manifest'
import type { ExtensionManifest } from './manifest'
import {
  resolveLimits,
  runnerLimits,
  validateLimitOverrides,
} from './runtime-config'
import type { PluginLimits } from './runtime-config'
import type {
  ExtensionAnalysisKindDeclaration,
  ExtensionField,
  ExtensionRunner,
  ExtensionRunnerPoint,
  ExtensionValue,
} from './points'
import type { PythonResultRow } from '../pipelines/python'
import { pluginStatement } from './python-host.server'
import { REMOTE_DEFAULT_TIMEOUT_SECONDS } from './remote-config'
import {
  RemoteCallError,
  callRemote,
  openRemoteSecret,
} from './remote-runtime.server'
import type { RemoteKind } from './remote-runtime.server'
import { parseActionResult, parseScreenResult } from './screens'
import type { ActionResult, ScreenResult } from './screens'
import type {
  ExtensionColumnDeclaration,
  ExtensionColumnValueType,
} from './hooks'
import {
  databaseStore,
  ensureEnvironment,
  runnerEnvironments,
} from './runtime-settings.server'
import type { PluginRuntimeRow } from './runtime-settings.server'

export class ExtensionRunError extends Error {
  readonly code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'ExtensionRunError'
    this.code = code
  }
}

export interface ExtensionInstallRow {
  id: string
  key: string
  name: string
  status: string
  manifest: unknown
  disabledPoints: string[]
}

export interface PluginRunRecord {
  workspaceId: string
  extensionId: string
  extensionKey: string
  kind: string
  entry: string
  ok: boolean
  durationMs: number
  error: string | null
  output: string[]
}

export interface ExtensionRuntimeDeps {
  /** Reads a record as the acting person; the default asks the database. */
  loadRecord?: (
    workspaceId: string,
    actorUserId: string,
    recordId: string,
  ) => Promise<RecordSnapshot | null>

  loadInstall: (
    workspaceId: string,
    key: string,
  ) => Promise<ExtensionInstallRow | null>

  loadPackage: (
    workspaceId: string,
    extensionId: string,
  ) => Promise<Record<string, string> | null>

  loadRuntime?: (
    workspaceId: string,
    extensionId: string,
  ) => Promise<PluginRuntimeRow | null>

  loadSettings?: (
    workspaceId: string,
    extensionId: string,
    scope: string,
  ) => Promise<Record<string, string>>

  listRuntime?: (workspaceId: string) => Promise<PluginRuntimeRow[]>

  settleEnvironment?: (
    workspaceId: string,
    row: PluginRuntimeRow,
  ) => Promise<PluginRuntimeRow>
  executePython: typeof executePythonTransform

  /** Runs a plugin that lives at an outside address. Tests give their own. */
  callRemote?: typeof callRemote

  invoke?: typeof invokeExtension

  recordRun?: (run: PluginRunRecord) => Promise<void>
  audit: (event: {
    workspaceId: string
    actorUserId: string
    extensionId: string
    payload: NamedValues
  }) => Promise<void>
  now: () => number
}

const namedValuesSchema = z.record(z.string(), z.unknown())

type NamedValues = z.infer<typeof namedValuesSchema>

const tableRowSchema = z.record(z.string(), z.json())

type TableRow = z.infer<typeof tableRowSchema>

const DATE = /^\d{4}-\d{2}-\d{2}$/

function matches<Value>(
  type: ExtensionField['type'],

  value: Value,
): boolean {
  switch (type) {
    case 'text':
      return z.string().safeParse(value).success
    case 'number':
      return z.number().finite().safeParse(value).success
    case 'integer':
      return z.number().refine(Number.isSafeInteger).safeParse(value).success
    case 'boolean':
      return z.boolean().safeParse(value).success
    case 'date':
      return z.string().regex(DATE).safeParse(value).success
    case 'json':
      return value !== undefined
  }
}

export function checkDeclaredValues<Value>(
  fields: readonly ExtensionField[],

  value: Value,
  what: 'input' | 'answer',
): NamedValues {
  const parsed = namedValuesSchema.safeParse(value)

  if (!parsed.success) {
    throw new ExtensionRunError(
      what === 'input' ? 'bad_input' : 'bad_answer',
      what === 'input'
        ? 'The input has to be an object of named values.'
        : 'The plugin’s answer is not an object of named values.',
    )
  }

  const given = parsed.data
  const out: NamedValues = {}

  for (const field of fields) {
    const present =
      given[field.name] !== undefined && given[field.name] !== null

    if (!present) {
      if (field.required)
        throw new ExtensionRunError(
          what === 'input' ? 'bad_input' : 'bad_answer',
          what === 'input'
            ? `“${field.name}” is needed.`
            : `The plugin’s answer is missing “${field.name}”.`,
        )
      continue
    }

    if (!matches(field.type, given[field.name])) {
      throw new ExtensionRunError(
        what === 'input' ? 'bad_input' : 'bad_answer',
        `“${field.name}” should be ${field.type === 'json' ? 'a value' : `a ${field.type}`}.`,
      )
    }

    out[field.name] = given[field.name]
  }

  if (what === 'input') {
    const unknownKey = Object.keys(given).find(
      (key) => !fields.some((field) => field.name === key),
    )

    if (unknownKey)
      throw new ExtensionRunError(
        'bad_input',
        `“${unknownKey}” is not something this plugin reads.`,
      )
  }

  return out
}

function failureText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}

function pythonMessage(cause: unknown): ExtensionRunError {
  const raw = cause instanceof Error ? cause.message : String(cause)

  if (raw.startsWith('PluginError: '))
    return new ExtensionRunError('plugin_refused', raw.slice(13, 513))

  const refusal = z.looseObject({ code: z.string() }).safeParse(cause)
  const code = refusal.success ? refusal.data.code : 'python_failed'

  return new ExtensionRunError(
    code,
    code === 'runner_unavailable' ||
      code === 'transform_timed_out' ||
      code === 'environment_not_ready' ||
      code === 'network_unavailable' ||
      code === 'input_too_large' ||
      code === 'output_too_large'
      ? raw.slice(0, 500)
      : `The plugin stopped with an error. ${raw}`.slice(0, 500),
  )
}

export async function pluginLimits(
  deps: Pick<ExtensionRuntimeDeps, 'loadRuntime'>,
  workspaceId: string,
  extensionId: string,
): Promise<PluginLimits> {
  const row = await deps.loadRuntime?.(workspaceId, extensionId)

  return resolveLimits(row?.limitOverrides)
}

function settingValues(parameters: PythonInputRow): string[] {
  const settings = z
    .looseObject({
      input: z.looseObject({ _settings: z.record(z.string(), z.unknown()) }),
    })
    .safeParse(parameters)

  if (!settings.success) return []

  return Object.values(settings.data.input._settings).flatMap((value) => {
    const text = z.string().safeParse(value)

    return text.success ? [text.data] : []
  })
}

async function keepRun(
  deps: ExtensionRuntimeDeps,
  workspaceId: string,
  resolved: ResolvedInstall,
  parameters: PythonInputRow,
  run: {
    ok: boolean
    durationMs: number
    error: string | null
    output: string[]
    hidden: readonly string[]
  },
): Promise<void> {
  if (!deps.recordRun) return

  const named = z
    .looseObject({ kind: z.string().optional(), entry: z.string().optional() })
    .safeParse(parameters)

  try {
    await deps.recordRun({
      workspaceId,
      extensionId: resolved.install.id,
      extensionKey: resolved.install.key,
      kind: named.success ? (named.data.kind ?? 'operation') : 'operation',
      entry: named.success ? (named.data.entry ?? '') : '',
      ok: run.ok,
      durationMs: Math.max(0, Math.round(run.durationMs)),
      error: run.error === null ? null : hideSecrets(run.error, run.hidden),
      output: run.output.map((line) => hideSecrets(line, run.hidden)),
    })
  } catch {
    // Keeping the log is best effort.
  }
}

export async function runPackage(
  deps: ExtensionRuntimeDeps,
  workspaceId: string,
  resolved: ResolvedInstall,

  job: { inputs: unknown; parameters: unknown } & Partial<
    Pick<PythonTransformInput, 'contract'>
  >,
) {
  const files = await deps.loadPackage(workspaceId, resolved.install.id)

  if (!files)
    throw new ExtensionRunError(
      'no_package',
      'This plugin has no code installed. Upload it again from Settings › Plugins.',
    )

  let runtime =
    (await deps.loadRuntime?.(workspaceId, resolved.install.id)) ?? null

  const limits = resolveLimits(runtime?.limitOverrides)
  let environment: string | undefined

  if (runtime?.remoteUrl)
    return runRemote(deps, workspaceId, resolved, runtime, job, limits)

  if (runtime && runtime.requirements.length > 0) {
    if (runtime.environmentState !== 'ready' || !runtime.environmentId)
      runtime =
        (await deps.settleEnvironment?.(workspaceId, runtime)) ?? runtime

    if (runtime.environmentState === 'failed')
      throw new ExtensionRunError(
        'environment_failed',
        `This plugin’s Python packages could not be installed: ${(runtime.environmentError ?? 'the installer gave no reason').replace(/[.\s]+$/, '')}. An administrator can try again in Settings › Plugins.`,
      )

    if (runtime.environmentState !== 'ready' || !runtime.environmentId)
      throw new ExtensionRunError(
        'environment_not_ready',
        'This plugin’s Python packages are still being installed. Try again in a few minutes.',
      )
    environment = runtime.environmentId
  }

  try {
    const inputs = pythonInputsSchema.safeParse(job.inputs)
    const parameters = pythonInputRowSchema.safeParse(job.parameters)

    if (!inputs.success || !parameters.success)
      throw new PipelinePythonError(
        'Python inputs and parameters must contain finite JSON values.',
      )

    const call: PythonTransformInput = {
      ...job,
      statement: pluginStatement(files),
      limits: runnerLimits(limits),
      inputs: inputs.data,
      parameters: parameters.data,
    }

    if (environment) call.environment = environment

    if (runtime && runtime.networkHosts.length > 0)
      call.network = runtime.networkHosts

    const started = deps.now()
    const hidden = settingValues(parameters.data)

    try {
      const result = await deps.executePython(call)

      await keepRun(deps, workspaceId, resolved, parameters.data, {
        ok: true,
        durationMs: deps.now() - started,
        error: null,
        output: result.logs,
        hidden,
      })

      return result
    } catch (failure) {
      await keepRun(deps, workspaceId, resolved, parameters.data, {
        ok: false,
        durationMs: deps.now() - started,
        error: failureText(failure),
        output: failure instanceof PipelinePythonError ? failure.logs : [],
        hidden,
      })
      throw failure
    }
  } catch (error) {
    const refused = z.looseObject({ code: z.string() }).safeParse(error)

    if (
      environment &&
      runtime &&
      refused.success &&
      refused.data.code === 'environment_not_ready'
    )
      await deps
        .settleEnvironment?.(workspaceId, {
          ...runtime,
          environmentId: null,
          environmentState: 'none',
        })
        .catch(() => undefined)
    throw pythonMessage(error)
  }
}

const remoteKindSchema = z.enum([
  'analysis',
  'screen',
  'column',
  'action',
  'step',
  'rows',
  'file-rows',
  'file-value',
  'export',
  'check',
])

/** What the runner is asked to do, in the words an outside address is sent. Anything else is an operation. */
const remoteKind = (kind: string): RemoteKind =>
  remoteKindSchema.safeParse(kind).data ?? 'operation'

async function runRemote(
  deps: ExtensionRuntimeDeps,
  workspaceId: string,
  resolved: ResolvedInstall,
  runtime: PluginRuntimeRow,
  job: Parameters<typeof runPackage>[3],
  limits: PluginLimits,
): Promise<{ rows: PythonResultRow[]; logs: string[]; runtime: string }> {
  const parameters = pythonInputRowSchema.safeParse(job.parameters)

  if (!parameters.success || !runtime.remoteUrl)
    throw new ExtensionRunError(
      'bad_input',
      'The call could not be read as finite JSON values.',
    )

  const secret = runtime.remoteSecret
    ? openRemoteSecret(runtime.remoteSecret)
    : null

  if (!secret)
    throw new ExtensionRunError(
      'not_set_up',
      'This plugin has no signing key. An administrator makes one in Settings › Workspace › Plugins.',
    )

  const asked = z
    .looseObject({
      kind: z.string(),
      entry: z.string(),
      input: pythonInputRowSchema.optional(),
    })
    .safeParse(parameters.data)

  const tables = pythonInputsSchema.safeParse(job.inputs)

  if (!asked.success || !tables.success)
    throw new ExtensionRunError(
      'bad_input',
      'The call could not be read as finite JSON values.',
    )

  const explicit = validateLimitOverrides(runtime.limitOverrides).value
  const hidden = settingValues(parameters.data)
  const started = deps.now()

  const call = deps.callRemote ?? callRemote

  try {
    const result = await call(
      {
        url: runtime.remoteUrl,
        secret,
        allowPrivate: runtime.remoteAllowPrivate === true,
      },
      {
        plugin: resolved.install.key,
        workspaceId,
        kind: remoteKind(asked.data.kind),
        entry: asked.data.entry,
        input: asked.data.input ?? {},
        inputs: tables.data,
        ...(job.contract !== undefined && { contract: job.contract }),
      },
      {
        timeoutMs:
          (explicit.timeoutSeconds ?? REMOTE_DEFAULT_TIMEOUT_SECONDS) * 1000,
        maxBytes: Math.round(limits.dataMb * 1024 * 1024),
        maxRows: limits.rows,
      },
    )

    await keepRun(deps, workspaceId, resolved, parameters.data, {
      ok: true,
      durationMs: deps.now() - started,
      error: null,
      output: result.logs,
      hidden,
    })

    return { rows: result.rows, logs: result.logs, runtime: 'remote' }
  } catch (failure) {
    await keepRun(deps, workspaceId, resolved, parameters.data, {
      ok: false,
      durationMs: deps.now() - started,
      error: failureText(failure),
      output: [],
      hidden,
    })

    if (failure instanceof RemoteCallError)
      throw new ExtensionRunError(
        failure.code === 'remote_refused' ? 'plugin_refused' : failure.code,
        hideSecrets(failure.message, hidden),
      )

    throw failure
  }
}

export interface ResolvedInstall {
  install: ExtensionInstallRow
  manifest: ExtensionManifest
}

export async function openExtensionPoint(
  deps: Pick<ExtensionRuntimeDeps, 'loadInstall'>,
  workspaceId: string,
  key: string,
  point: ExtensionRunnerPoint,
): Promise<ResolvedInstall> {
  const resolved = await openInstall(deps, workspaceId, key)
  assertPointOn(resolved.install, point)

  return resolved
}

function assertPointOn(
  install: ExtensionInstallRow,
  point: ExtensionRunnerPoint,
) {
  if (install.disabledPoints.includes(point)) {
    throw new ExtensionRunError(
      'point_off',
      'An administrator has switched this part of the plugin off.',
    )
  }
}

async function openInstall(
  deps: Pick<ExtensionRuntimeDeps, 'loadInstall'>,
  workspaceId: string,
  key: string,
): Promise<ResolvedInstall> {
  const install = await deps.loadInstall(workspaceId, key)

  if (!install) {
    throw new ExtensionRunError(
      'not_installed',
      'That plugin is no longer installed in this workspace.',
    )
  }

  if (install.status !== 'enabled') {
    throw new ExtensionRunError(
      'not_enabled',
      'That plugin is no longer enabled in this workspace.',
    )
  }

  let manifest: ExtensionManifest

  try {
    manifest = parseExtensionManifest(install.manifest)
  } catch {
    throw new ExtensionRunError(
      'bad_manifest',
      'That plugin’s declaration can’t be read.',
    )
  }

  return { install, manifest }
}

export async function openCallable(
  deps: Pick<ExtensionRuntimeDeps, 'loadInstall'>,
  workspaceId: string,
  key: string,
  itemId: string,
): Promise<ResolvedInstall & { callable: CallableItem }> {
  const resolved = await openInstall(deps, workspaceId, key)
  const callable = findCallable(resolved.manifest, itemId)

  if (!callable) {
    throw new ExtensionRunError(
      'not_declared',
      'That plugin doesn’t offer this any more.',
    )
  }

  assertPointOn(resolved.install, callable.point)

  return { ...resolved, callable }
}

export interface InvokeArgs {
  workspaceId: string
  actorUserId: string
  extensionKey: string

  itemId: string
  input: unknown

  hostResults?: HostAnswer[]
}

export interface HostAnswer {
  ok: boolean
  result?: unknown
  error?: string
  code?: string
}

export interface HostCallRequest {
  name: string
  arguments: NamedValues
}

export interface InvokeResult {
  output: NamedValues
  runner: 'python'
  durationMs: number

  hostCalls?: HostCallRequest[]
}

function auditPayload(args: {
  resolved: ResolvedInstall
  point: ExtensionRunnerPoint
  itemId: string
  ok: boolean
  runner: string
  durationMs: number
  error?: string
}): NamedValues {
  const payload: NamedValues = {
    change: 'invoked',
    extensionKey: args.resolved.install.key,
    point: args.point,
    itemId: args.itemId,
    ok: args.ok,
    runner: args.runner,
    durationMs: args.durationMs,
    ...extensionAuditIdentity({
      extensionId: args.resolved.install.id,
      extensionKey: args.resolved.install.key,
      manifest: args.resolved.manifest,
    }),
  }

  if (args.error) payload.error = args.error.slice(0, 300)

  return payload
}

export function audit(
  deps: ExtensionRuntimeDeps,
  args: {
    workspaceId: string
    actorUserId: string
    resolved: ResolvedInstall
    point: ExtensionRunnerPoint
    itemId: string
    ok: boolean
    runner: string
    durationMs: number
    error?: string
  },
): Promise<void> {
  return deps
    .audit({
      workspaceId: args.workspaceId,
      actorUserId: args.actorUserId,
      extensionId: args.resolved.install.id,
      payload: auditPayload(args),
    })
    .catch(() => undefined)
}

export async function invokeExtension(
  args: InvokeArgs,
  deps: ExtensionRuntimeDeps = defaultDeps(),
): Promise<InvokeResult> {
  const resolved = await openCallable(
    deps,
    args.workspaceId,
    args.extensionKey,
    args.itemId,
  )

  const { callable } = resolved
  const declaration = callable.declaration
  const input = checkDeclaredValues(declaration.inputs, args.input, 'input')
  const started = deps.now()
  let sealed: string[] = []

  try {
    if (callable.runKind === 'publish') {
      const { publishFromCallable } = await import('./outgoing-runtime.server')

      const published = await publishFromCallable(
        deps,
        args.workspaceId,
        resolved,
        callable.id,
        input,
      )

      const durationMs = deps.now() - started
      await audit(deps, {
        workspaceId: args.workspaceId,
        actorUserId: args.actorUserId,
        resolved,
        point: callable.point,
        itemId: args.itemId,
        ok: true,
        runner: 'python',
        durationMs,
      })

      return { output: published, runner: 'python', durationMs }
    }

    if (callable.runKind === 'place') {
      const load =
        deps.loadRecord ??
        (await import('./event-hooks.server')).loadRecordForPlugin

      const recordId = z.string().min(1).safeParse(input[PLACE_RECORD_ID])

      if (!recordId.success)
        throw new ExtensionRunError(
          'bad_input',
          'Say which record to run this on.',
        )

      const found = await load(
        args.workspaceId,
        args.actorUserId,
        recordId.data,
      )

      if (!found)
        throw new ExtensionRunError(
          'bad_input',
          'That record isn’t there, or you can’t see it.',
        )

      const outcome = await runExtensionHook(
        {
          kind: 'place-action',
          workspaceId: args.workspaceId,
          actorUserId: args.actorUserId,
          extensionKey: args.extensionKey,
          point: 'record-actions',
          itemId: callable.id,
          context: { record: { ...found, locked: false } },
        },
        deps,
      )

      const output: NamedValues = {}

      if (outcome.kind === 'action') {
        if (outcome.notice) output.message = outcome.notice.text

        if (outcome.download) {
          output.filename = outcome.download.filename
          output.file_text = outcome.download.text
        }
      }

      return { output, runner: 'python', durationMs: deps.now() - started }
    }

    const step = callable.runKind === 'step'
    const tableNames = new Set(callable.tableNames)
    const tables: Record<string, TableRow[]> = {}
    const settings: NamedValues = {}

    for (const [name, value] of Object.entries(input)) {
      if (step && tableNames.has(name)) {
        const rows = z.array(tableRowSchema).safeParse(value)

        if (!rows.success)
          throw new ExtensionRunError(
            'bad_input',
            `“${name}” should be a list of rows, each an object of column values.`,
          )
        tables[name] = rows.data
      } else settings[name] = value
    }

    if (args.hostResults !== undefined && !step)
      settings.__host__ = args.hostResults

    const given = await operationSettings(args, deps, resolved, callable)

    if (given) settings._settings = given.values
    sealed = given?.secrets ?? []

    const stepDeclaration = step
      ? resolved.manifest.contributions['pipeline-steps']?.find(
          (entry) => entry.id === callable.id,
        )
      : undefined

    const contract = stepDeclaration
      ? columnContract(stepDeclaration.result.columns)
      : undefined

    const job: Parameters<typeof runPackage>[3] = {
      inputs: tables,
      parameters: {
        kind: callable.runKind,
        entry: declaration.runner.entry,
        input: settings,
      },
    }

    if (contract) job.contract = contract

    const result = await runPackage(deps, args.workspaceId, resolved, job)

    const asked = step ? undefined : result.rows.at(0)?.__host_calls__

    if (asked !== undefined) {
      if (args.hostResults === undefined || !Array.isArray(asked))
        throw new ExtensionRunError(
          'bad_input',
          'This operation needs to call into Sheetbase, which only works when it is run from the app’s own screen for it.',
        )
      const hostCalls: HostCallRequest[] = []

      for (const entry of z.array(z.unknown()).parse(asked)) {
        const call = z
          .looseObject({
            name: z.string(),
            arguments: namedValuesSchema.optional(),
          })
          .safeParse(entry)

        if (!call.success) continue
        hostCalls.push({
          name: call.data.name,
          arguments: call.data.arguments ?? {},
        })
      }

      return {
        output: {},
        runner: 'python',
        durationMs: deps.now() - started,
        hostCalls,
      }
    }

    const output = step
      ? { rows: result.rows }
      : checkDeclaredValues(
          declaration.outputs,
          result.rows.at(0) ?? {},
          'answer',
        )

    const durationMs = deps.now() - started
    await audit(deps, {
      workspaceId: args.workspaceId,
      actorUserId: args.actorUserId,
      resolved,
      point: callable.point,
      itemId: args.itemId,
      ok: true,
      runner: 'python',
      durationMs,
    })

    return { output, runner: 'python', durationMs }
  } catch (error) {
    await audit(deps, {
      workspaceId: args.workspaceId,
      actorUserId: args.actorUserId,
      resolved,
      point: callable.point,
      itemId: args.itemId,
      ok: false,
      runner: 'python',
      durationMs: deps.now() - started,
      error: hideSecrets(
        error instanceof Error ? error.message : String(error),
        sealed,
      ),
    })

    if (sealed.length > 0 && error instanceof ExtensionRunError)
      throw new ExtensionRunError(
        error.code,
        hideSecrets(error.message, sealed),
      )
    throw error
  }
}

function hideSecrets(text: string, secrets: readonly string[]): string {
  let out = text

  for (const secret of secrets) {
    if (secret.length >= 4) out = out.split(secret).join('•••')
  }

  return out
}

async function operationSettings(
  args: InvokeArgs,
  deps: ExtensionRuntimeDeps,
  resolved: ResolvedInstall,
  callable: {
    point: string
    id: string
    declaration: {
      settings?: ReadonlyArray<{
        name: string
        label: string
        secret: boolean
        required: boolean
      }>
    }
  },
): Promise<{ values: Record<string, string>; secrets: string[] } | null> {
  const declared =
    callable.point === 'operations' ? callable.declaration.settings : undefined

  if (!declared || declared.length === 0) return null

  const stored =
    (await deps.loadSettings?.(
      args.workspaceId,
      resolved.install.id,
      'operations',
    )) ?? {}

  const values: Record<string, string> = {}
  const secrets: string[] = []

  for (const setting of declared) {
    const value = z.string().safeParse(stored[setting.name]).data

    if (setting.required && !value?.trim())
      throw new ExtensionRunError(
        'not_set_up',
        `“${setting.label}” isn’t set up yet. An administrator sets it in Settings › Plugins.`,
      )

    if (value !== undefined) {
      values[setting.name] = value

      if (setting.secret) secrets.push(value)
    }
  }

  return { values, secrets }
}

export function columnContract(
  columns: ReadonlyArray<{ name: string; type: 'number' | 'text' }>,
) {
  return {
    output: {
      columns: columns.map((column) => ({
        name: column.name,
        type:
          column.type === 'number' ? ('decimal' as const) : ('text' as const),
        nullable: true,
      })),
      additionalColumns: false,
    },
  }
}

export interface AnalysisArgs {
  workspaceId: string
  actorUserId: string
  extensionKey: string
  kindId: string

  rows: TableRow[]
}

export interface AnalysisOutcome {
  columns: ExtensionAnalysisKindDeclaration['result']['columns']
  rows: TableRow[]
  chart: ExtensionAnalysisKindDeclaration['result']['chart'] | null
  durationMs: number
}

export async function runExtensionAnalysis(
  args: AnalysisArgs,
  deps: ExtensionRuntimeDeps = defaultDeps(),
): Promise<AnalysisOutcome> {
  const resolved = await openExtensionPoint(
    deps,
    args.workspaceId,
    args.extensionKey,
    'analysis-kinds',
  )

  const declaration = resolved.manifest.contributions['analysis-kinds']?.find(
    (entry) => entry.id === args.kindId,
  )

  if (!declaration) {
    throw new ExtensionRunError(
      'not_declared',
      'That plugin doesn’t offer this any more.',
    )
  }

  const started = deps.now()

  try {
    const result = await runPackage(deps, args.workspaceId, resolved, {
      inputs: { data: args.rows },
      parameters: { kind: 'analysis', entry: declaration.runner.entry },
      contract: columnContract(declaration.result.columns),
    })

    const durationMs = deps.now() - started
    await audit(deps, {
      workspaceId: args.workspaceId,
      actorUserId: args.actorUserId,
      resolved,
      point: 'analysis-kinds',
      itemId: args.kindId,
      ok: true,
      runner: 'python',
      durationMs,
    })

    return {
      columns: declaration.result.columns,
      rows: result.rows,
      chart: declaration.result.chart ?? null,
      durationMs,
    }
  } catch (error) {
    await audit(deps, {
      workspaceId: args.workspaceId,
      actorUserId: args.actorUserId,
      resolved,
      point: 'analysis-kinds',
      itemId: args.kindId,
      ok: false,
      runner: 'python',
      durationMs: deps.now() - started,
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}

export type HookArgs = {
  workspaceId: string
  actorUserId: string
  extensionKey: string
} & (
  | {
      kind: 'screen'
      point: 'blocks' | 'panels'
      itemId: string
      context: NamedValues
      state: unknown
      event: { action: string; values: NamedValues } | null
    }
  | {
      kind: 'column'
      itemId: string
      rows: TableRow[]
    }
  | {
      kind: 'column-action'
      itemId: string
      actionId: string
      rows: TableRow[]
    }
  | {
      kind: 'row-action'
      itemId: string
      rows: TableRow[]
    }
  | {
      kind: 'place-action'
      point: 'record-actions' | 'block-actions' | 'slash-commands'
      itemId: string
      context: NamedValues
    }
)

export type HookOutcome =
  | ({ kind: 'screen'; durationMs: number } & ScreenResult)
  | {
      kind: 'column'
      values: Array<string | number | boolean | null>
      value: ExtensionColumnValueType
      durationMs: number
    }
  | ({ kind: 'action'; durationMs: number; insert?: string } & ActionResult)

function columnValue(
  type: ExtensionColumnValueType,

  value: ExtensionValue,
): string | number | boolean | null {
  if (value === null || value === undefined) return null

  const schema =
    type === 'number'
      ? z.number().finite()
      : type === 'boolean'
        ? z.boolean()
        : z.string().max(100_000)

  const parsed = schema.safeParse(value)

  if (!parsed.success)
    throw new ExtensionRunError(
      'bad_answer',
      `The plugin’s column gave a value that isn’t ${type === 'number' ? 'a number' : type === 'boolean' ? 'true or false' : 'text'}.`,
    )

  return parsed.data
}

function checkRows(rows: TableRow[], maxRows: number, inputs?: string[]) {
  if (rows.length > maxRows)
    throw new ExtensionRunError(
      'bad_input',
      `That is more than ${maxRows} rows, which is more than this plugin is set up to take. An administrator can raise this in Settings → Plugins.`,
    )

  if (!inputs) return rows
  const keep = new Set(['id', ...inputs])

  return rows.map((row) =>
    Object.fromEntries(Object.entries(row).filter(([key]) => keep.has(key))),
  )
}

function placeDeclaration(
  contributions: ExtensionManifest['contributions'],
  point: 'record-actions' | 'block-actions' | 'slash-commands',
  itemId: string,
) {
  const list:
    | Array<{
        id: string
        runner: ExtensionRunner
        kinds?: string[]
        blocks?: string[]
      }>
    | undefined = contributions[point]

  return list?.find((item) => item.id === itemId)
}

/** A place only ever sees what it declared it is for. */
function checkPlaceContext(
  point: 'record-actions' | 'block-actions' | 'slash-commands',
  declared: { kinds?: string[]; blocks?: string[] },
  context: NamedValues,
): void {
  const refuse = (message: string) =>
    new ExtensionRunError('bad_input', message)

  if (point === 'record-actions') {
    const record = placeRecord(context.record)

    if (!record) throw refuse('Send the record this is for.')

    if (declared.kinds && !declared.kinds.includes(record.kind))
      throw refuse('This plugin doesn’t offer that for this kind of record.')
  } else if (point === 'block-actions') {
    const block = z.object({ type: z.string() }).safeParse(context.block)

    if (!block.success || !placeRecord(context.record))
      throw refuse('Send the block and the record it is on.')

    if (declared.blocks && !declared.blocks.includes(block.data.type))
      throw refuse('This plugin doesn’t offer that for this kind of block.')
  } else if (context.record !== undefined && !placeRecord(context.record))
    throw refuse('Send the record the page belongs to.')
}

const placeRecordSchema = z.looseObject({
  id: z.string().min(1).max(100),
  kind: z.string().min(1).max(100),
})

function placeRecord(value: ExtensionValue) {
  const parsed = placeRecordSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

const MAX_INSERT_CHARS = 20_000

interface SplitAnswer {
  rest: TableRow
  insert?: string
}

/** A slash command may answer with `insert`, text for the page. */
function splitInsert(answer: TableRow): SplitAnswer {
  const { insert, ...rest } = answer
  const text = z.string().max(MAX_INSERT_CHARS).nullish().safeParse(insert)

  if (!text.success)
    throw new ExtensionRunError(
      'bad_answer',
      `The plugin’s text for the page is more than ${MAX_INSERT_CHARS} characters or isn’t text.`,
    )

  if (text.data === undefined || text.data === null) return { rest }

  return { rest, insert: text.data }
}

export async function runExtensionHook(
  args: HookArgs,
  deps: ExtensionRuntimeDeps = defaultDeps(),
): Promise<HookOutcome> {
  const point =
    args.kind === 'screen'
      ? args.point
      : args.kind === 'row-action'
        ? 'row-actions'
        : args.kind === 'place-action'
          ? args.point
          : 'columns'

  const resolved = await openExtensionPoint(
    deps,
    args.workspaceId,
    args.extensionKey,
    point,
  )

  const limits = await pluginLimits(deps, args.workspaceId, resolved.install.id)

  const gone = () =>
    new ExtensionRunError(
      'not_declared',
      'That plugin doesn’t offer this any more.',
    )

  const contributions = resolved.manifest.contributions
  let entry: string
  let job: Parameters<typeof runPackage>[3]
  let column: ExtensionColumnDeclaration | undefined
  let rowsGiven: TableRow[] = []

  if (args.kind === 'screen') {
    const declared = (
      args.point === 'blocks' ? contributions.blocks : contributions.panels
    )?.find((item) => item.id === args.itemId)

    if (!declared?.screen) throw gone()

    if (
      new TextEncoder().encode(JSON.stringify([args.context, args.state]))
        .length >
      limits.dataMb * 1024 * 1024
    )
      throw new ExtensionRunError(
        'bad_input',
        'That is too much data for a screen.',
      )
    entry = declared.screen.entry
    job = {
      inputs: {},
      parameters: {
        kind: 'screen',
        entry,
        input: {
          context: args.context,
          state: args.state ?? null,
          event: args.event,
        },
      },
    }
  } else if (args.kind === 'place-action') {
    const declared = placeDeclaration(contributions, args.point, args.itemId)

    if (!declared) throw gone()
    checkPlaceContext(args.point, declared, args.context)
    entry = declared.runner.entry
    job = {
      inputs: {},
      parameters: { kind: 'action', entry, input: args.context },
    }
  } else if (args.kind === 'row-action') {
    const declared = contributions['row-actions']?.find(
      (item) => item.id === args.itemId,
    )

    if (!declared) throw gone()

    if (declared.selection === 'one' && args.rows.length !== 1)
      throw new ExtensionRunError(
        'bad_input',
        'Choose exactly one row for this.',
      )

    if (args.rows.length === 0)
      throw new ExtensionRunError('bad_input', 'Choose at least one row.')
    rowsGiven = checkRows(args.rows, limits.rows, declared.inputs)
    entry = declared.runner.entry
    job = {
      inputs: {},
      parameters: { kind: 'action', entry, input: { rows: rowsGiven } },
    }
  } else {
    column = contributions.columns?.find((item) => item.id === args.itemId)

    if (!column) throw gone()
    rowsGiven = checkRows(args.rows, limits.rows, column.inputs)

    if (args.kind === 'column') {
      entry = column.runner.entry
      job = {
        inputs: { data: rowsGiven },
        parameters: { kind: 'column', entry },
      }
    } else {
      const action = column.actions?.find((item) => item.id === args.actionId)

      if (!action) throw gone()
      entry = action.runner.entry
      job = {
        inputs: {},
        parameters: { kind: 'action', entry, input: { rows: rowsGiven } },
      }
    }
  }

  const itemId = args.itemId
  const started = deps.now()

  const record = (ok: boolean, cause?: unknown) => {
    const failure = cause === undefined ? {} : { error: failureText(cause) }

    return audit(deps, {
      workspaceId: args.workspaceId,
      actorUserId: args.actorUserId,
      resolved,
      point,
      itemId,
      ok,
      runner: 'python',
      durationMs: deps.now() - started,
      ...failure,
    })
  }

  try {
    const result = await runPackage(deps, args.workspaceId, resolved, job)
    const first = result.rows.at(0) ?? {}
    const durationMs = deps.now() - started
    let outcome: HookOutcome

    if (args.kind === 'screen') {
      const parsed = parseScreenResult(first)

      if (!parsed.ok)
        throw new ExtensionRunError(
          'bad_answer',
          `The plugin’s screen can’t be drawn: ${parsed.errors.slice(0, 3).join('; ')}`,
        )
      outcome = { kind: 'screen', durationMs, ...parsed.result }
    } else if (args.kind === 'column') {
      const values = first.values

      if (!Array.isArray(values) || values.length !== rowsGiven.length)
        throw new ExtensionRunError(
          'bad_answer',
          'The plugin’s column has to give one value for every row.',
        )
      outcome = {
        kind: 'column',
        values: values.map((value) => columnValue(column!.value, value)),
        value: column!.value,
        durationMs,
      }
    } else {
      const placed = args.kind === 'place-action' ? splitInsert(first) : null
      const parsed = parseActionResult(placed ? placed.rest : first)

      if (!parsed.ok)
        throw new ExtensionRunError(
          'bad_answer',
          `The plugin’s answer can’t be used: ${parsed.errors.slice(0, 3).join('; ')}`,
        )

      if (placed?.insert !== undefined && args.kind === 'place-action') {
        if (args.point !== 'slash-commands')
          throw new ExtensionRunError(
            'bad_answer',
            'Only a slash command can put text into the page.',
          )
        outcome = {
          kind: 'action',
          durationMs,
          insert: placed.insert,
          ...parsed.result,
        }
      } else outcome = { kind: 'action', durationMs, ...parsed.result }
    }

    await record(true)

    return outcome
  } catch (error) {
    await record(false, error)
    throw error
  }
}

export function defaultDeps(): ExtensionRuntimeDeps {
  const store = databaseStore()

  return {
    executePython: executePythonTransform,
    now: () => Date.now(),
    loadRuntime: (workspaceId, extensionId) =>
      store.load(workspaceId, extensionId),
    listRuntime: (workspaceId) => store.list(workspaceId),
    loadSettings: async (workspaceId, extensionId, scope) => {
      const { databaseSettingsStore, openSettings } =
        await import('./plugin-settings.server')

      return openSettings(
        databaseSettingsStore(),
        workspaceId,
        extensionId,
        scope,
      )
    },
    settleEnvironment: (workspaceId, row) =>
      ensureEnvironment(
        { store, runner: runnerEnvironments },
        workspaceId,
        row,
      ),
    loadInstall: async (workspaceId, key) => {
      const [{ db }, { extensions }, { and, eq }] = await Promise.all([
        import('#/db/client.server'),
        import('#/db/schema'),
        import('drizzle-orm'),
      ])

      const rows = await db
        .select({
          id: extensions.id,
          key: extensions.key,
          name: extensions.name,
          status: extensions.status,
          manifest: extensions.manifest,
          disabledPoints: extensions.disabledPoints,
        })
        .from(extensions)
        .where(
          and(eq(extensions.workspaceId, workspaceId), eq(extensions.key, key)),
        )

      return rows.at(0) ?? null
    },
    loadPackage: async (workspaceId, extensionId) => {
      const [{ db }, { extensionPackages }, { and, eq }] = await Promise.all([
        import('#/db/client.server'),
        import('#/db/schema'),
        import('drizzle-orm'),
      ])

      const rows = await db
        .select({ files: extensionPackages.files })
        .from(extensionPackages)
        .where(
          and(
            eq(extensionPackages.workspaceId, workspaceId),
            eq(extensionPackages.extensionId, extensionId),
          ),
        )

      return (
        z.record(z.string(), z.string()).safeParse(rows.at(0)?.files).data ??
        null
      )
    },
    recordRun: async (run) => {
      const [{ db }, { sql }] = await Promise.all([
        import('#/db/client.server'),
        import('drizzle-orm'),
      ])

      await db.execute(
        sql`SELECT internal.record_extension_run(
          ${run.workspaceId}::uuid, ${run.extensionId}::uuid, ${run.extensionKey},
          ${run.kind}, ${run.entry}, ${run.ok}, ${run.durationMs}::int,
          ${run.error},
          ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(run.output)}::jsonb)))`,
      )
    },
    audit: async ({ workspaceId, actorUserId, extensionId, payload }) => {
      const [{ db }, { sql }] = await Promise.all([
        import('#/db/client.server'),
        import('drizzle-orm'),
      ])

      await db.execute(
        sql`SELECT internal.emit_change_event_as_actor(
          ${actorUserId}, ${workspaceId}::uuid, 'extension', ${extensionId}::uuid,
          'update', NULL, NULL, ${JSON.stringify(payload)}::jsonb)`,
      )
    },
  }
}
