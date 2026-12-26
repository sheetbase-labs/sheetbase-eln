import { z } from 'zod'
import {
  EXECUTION_TIMEOUT_SECONDS,
  INPUT_FIELD_LIMIT,
  INPUT_ROW_LIMIT,
  PAYLOAD_BYTE_LIMIT,
  RESULT_CELL_LIMIT,
  formatByteSize,
} from './pipeline-limits'
import { PYTHON_RUNNER_NOT_SET_UP } from './extensions/runtime-config'
import type { RunnerLimits } from './extensions/runtime-config'
import { pythonResultRowsSchema } from './pipelines/python'
import type {
  PythonContract,
  PythonEnvironment,
  PythonResultRow,
} from './pipelines/python'
import {
  pipelineJsonObjectSchema,
  pipelineJsonValueSchema,
} from './pipelines/types'

export type { PythonEnvironment }

export type PythonInputValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | Date
  | Buffer
  | bigint
  | PythonInputValue[]
  | { [key: string]: PythonInputValue }

export const pythonInputValueSchema: z.ZodType<PythonInputValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.nan(),
    z.literal(Infinity),
    z.literal(-Infinity),
    z.boolean(),
    z.null(),
    z.undefined(),
    z.instanceof(Date),
    z.instanceof(Buffer),
    z.bigint(),
    z.array(pythonInputValueSchema),
    pythonInputRowSchema,
  ]),
)

export const pythonInputRowSchema = z.custom<{
  [key: string]: PythonInputValue
}>((value) => {
  const record = rowObjectSchema.safeParse(value)

  return (
    record.success &&
    Object.values(record.data).every(
      (entry) => pythonInputValueSchema.safeParse(entry).success,
    )
  )
})

export type PythonInputRow = z.infer<typeof pythonInputRowSchema>

export const pythonInputRowsSchema = z.array(pythonInputRowSchema)

export type PythonInputRows = z.infer<typeof pythonInputRowsSchema>

export const pythonInputsSchema = z.custom<Record<string, PythonInputRows>>(
  (value) => {
    const inputs = rowObjectSchema.safeParse(value)

    return (
      inputs.success &&
      Object.values(inputs.data).every(
        (rows) => pythonInputRowsSchema.safeParse(rows).success,
      )
    )
  },
)

export interface PythonTransformInput {
  statement: string

  artefactKey?: string
  runtime?: string

  requirements?: string[]

  contract?: PythonContract
  inputs: z.infer<typeof pythonInputsSchema>
  parameters: PythonInputRow

  limits?: RunnerLimits

  environment?: string

  network?: string[]
}

export interface PythonArtefact {
  name: string
  size: number
}

export interface PythonTransformResult {
  rows: PythonResultRow[]
  logs: string[]

  runtime: string

  environment?: PythonEnvironment

  files?: PythonArtefact[]

  usage?: PythonTransformUsage
}

export interface PythonTransformUsage {
  inputBytes: number

  outputBytes: number

  rows: number

  cells: number
}

interface PythonFailureDetail {
  logs?: string[]
  line?: number
}

export class PipelinePythonError extends Error {
  readonly logs: string[]

  readonly line?: number
  constructor(
    message: string,
    readonly code:
      | 'runner_unavailable'
      | 'transform_failed'
      | 'transform_timed_out'
      | 'input_too_large'
      | 'output_too_large'
      | 'environment_not_ready'
      | 'network_unavailable' = 'transform_failed',
    detail: PythonFailureDetail = {},
  ) {
    super(message)
    this.name = 'PipelinePythonError'
    this.logs = detail.logs ?? []
    this.line = detail.line
  }
}

const MAX_LOG_BYTES = 64 * 1024

const PLUGIN_LOG_BYTES = 1024 * 1024
const DIGEST_IMAGE = /^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$/

const rawRowRecordSchema = z.record(z.string(), z.unknown())

const rowObjectSchema = z.custom<object>(
  (value) => rawRowRecordSchema.safeParse(value).success,
)

const callableSchema = z.function()

const serializationNodeSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z
    .instanceof(Object)
    .refine((value) => !callableSchema.safeParse(value).success),
  rawRowRecordSchema,
  z.array(z.unknown()),
])

const workerObjectSchema = z.object({
  runtime: pipelineJsonValueSchema.optional(),
  rows: pipelineJsonValueSchema.optional(),
  logs: pipelineJsonValueSchema.optional(),
  line: pipelineJsonValueSchema.optional(),
  error: pipelineJsonValueSchema.optional(),
  code: pipelineJsonValueSchema.optional(),
  files: pipelineJsonValueSchema.optional(),
  environment: pipelineJsonValueSchema.optional(),
  python: pipelineJsonValueSchema.optional(),
  packages: pipelineJsonValueSchema.optional(),
  id: pipelineJsonValueSchema.optional(),
  state: pipelineJsonValueSchema.optional(),
})

type WorkerObject = z.infer<typeof workerObjectSchema>

const environmentSchema = z.object({
  python: z.string(),
  packages: z.custom<Record<string, string>>((value) => {
    const packages = pipelineJsonObjectSchema.safeParse(value)

    return (
      packages.success &&
      Object.values(packages.data).every(
        (version) => z.string().safeParse(version).success,
      )
    )
  }),
})

function readPackages(value: WorkerObject['packages']) {
  const parsed = pipelineJsonObjectSchema.safeParse(value)

  if (!parsed.success) return undefined

  return Object.fromEntries(
    Object.entries(parsed.data).flatMap(([name, version]) => {
      const text = z.string().safeParse(version)

      return text.success ? [[name, text.data] satisfies [string, string]] : []
    }),
  )
}

function measureRows(
  rows: PythonInputRow[] | z.infer<typeof pipelineJsonValueSchema> | undefined,
  side: 'input' | 'result',
  limits?: RunnerLimits,
) {
  const label = side === 'input' ? 'Python input' : 'Python result'
  const code = side === 'input' ? 'input_too_large' : 'output_too_large'

  const rowLimit = limits?.rows ?? INPUT_ROW_LIMIT
  const fieldLimit = limits ? Infinity : INPUT_FIELD_LIMIT
  const cellLimit = limits ? Infinity : RESULT_CELL_LIMIT

  if (!Array.isArray(rows))
    throw new PipelinePythonError(
      `${label} must be a list of row objects.`,
      code,
    )

  if (rows.length > rowLimit)
    throw new PipelinePythonError(
      `${label} has ${rows.length} rows, over the ${rowLimit} row limit.`,
      code,
    )
  let cells = 0

  for (const row of rows) {
    const record = rowObjectSchema.safeParse(row)

    if (!record.success)
      throw new PipelinePythonError(`${label} must contain row objects.`, code)
    const fields = Object.keys(record.data).length
    cells += fields

    if (fields > fieldLimit)
      throw new PipelinePythonError(
        `${label} has a row with ${fields} fields, over the ${INPUT_FIELD_LIMIT} field limit.`,
        code,
      )

    if (cells > cellLimit)
      throw new PipelinePythonError(
        `${label} has ${cells} cells, over the ${RESULT_CELL_LIMIT} cell limit.`,
        code,
      )
  }

  return { rows: rows.length, cells }
}

function serialize(input: PythonTransformInput): string {
  const limits = input.limits
  const byteLimit = limits?.bytes ?? PAYLOAD_BYTE_LIMIT
  const rowLimit = limits?.rows ?? INPUT_ROW_LIMIT
  const cellLimit = limits ? Infinity : RESULT_CELL_LIMIT

  if (
    !input.statement.trim() ||
    (!limits && input.statement.length > 128_000) ||
    !rowObjectSchema.safeParse(input.inputs).success ||
    !rowObjectSchema.safeParse(input.parameters).success
  )
    throw new PipelinePythonError(
      'Provide Python code, named input rows and parameters.',
    )
  let rows = 0
  let cells = 0

  for (const values of Object.values(input.inputs)) {
    const measured = measureRows(values, 'input', limits)
    cells += measured.cells
    rows += measured.rows
  }

  if (rows > rowLimit || cells > cellLimit)
    throw new PipelinePythonError(
      limits
        ? `Python input has ${rows} rows, over the ${rowLimit} row limit.`
        : `Python input has ${rows} rows and ${cells} cells, over the ${INPUT_ROW_LIMIT} row or ${RESULT_CELL_LIMIT} cell limit.`,
      'input_too_large',
    )
  let body: string

  try {
    // A setting the step leaves out (a contract, its packages) isn't sent;
    // inside the inputs and parameters, a missing value is still refused.
    const sent = Object.fromEntries(
      Object.entries(input).filter(([, value]) => value !== undefined),
    )

    body = JSON.stringify(sent, (_key, value: z.core.util.JSONType) => {
      serializationNodeSchema.parse(value)

      return value
    })
  } catch {
    throw new PipelinePythonError(
      'Python inputs and parameters must contain finite JSON values.',
    )
  }

  const bytes = Buffer.byteLength(body)

  if (bytes > byteLimit)
    throw new PipelinePythonError(
      `Python input is ${formatByteSize(bytes)}, over the ${formatByteSize(byteLimit)} limit.`,
      'input_too_large',
    )

  return body
}

function failureDetail(result: WorkerObject, logLimit: number = MAX_LOG_BYTES) {
  const detail: PythonFailureDetail = {}
  const logs = z.array(z.string()).safeParse(result.logs)
  const line = z.number().int().positive().safeParse(result.line)

  if (logs.success && Buffer.byteLength(logs.data.join('\n')) <= logLimit)
    detail.logs = logs.data

  if (line.success) detail.line = line.data

  return detail
}

async function boundedJson(
  response: Response,
  byteLimit: number = PAYLOAD_BYTE_LIMIT,
) {
  const declared = Number(response.headers.get('content-length'))

  if (declared > byteLimit)
    throw new PipelinePythonError(
      `Python response declares ${formatByteSize(declared)}, over the ${formatByteSize(byteLimit)} limit.`,
      'output_too_large',
    )

  if (!response.body)
    throw new PipelinePythonError(
      'Python runner returned an empty response.',
      'runner_unavailable',
    )
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0

  try {
    for (;;) {
      const next = await reader.read()

      if (next.done) break
      bytes += next.value.byteLength

      if (bytes > byteLimit) {
        await reader.cancel()
        throw new PipelinePythonError(
          `Python response is ${formatByteSize(bytes)}, over the ${formatByteSize(byteLimit)} limit.`,
          'output_too_large',
        )
      }

      chunks.push(next.value)
    }

    return {
      value: pipelineJsonValueSchema.parse(
        JSON.parse(Buffer.concat(chunks).toString('utf8')),
      ),
      bytes,
    }
  } catch (error) {
    if (error instanceof PipelinePythonError) throw error

    if (
      error instanceof Error &&
      ['TimeoutError', 'AbortError'].includes(error.name)
    )
      throw new PipelinePythonError(
        'Python execution timed out.',
        'transform_timed_out',
      )
    throw new PipelinePythonError(
      'Python runner returned an invalid response.',
      'runner_unavailable',
    )
  } finally {
    reader.releaseLock()
  }
}

export async function releasePythonArtefacts(
  artefactKey: string,
  keep: boolean,
): Promise<void> {
  const runnerUrl = process.env.PIPELINE_PYTHON_RUNNER_URL
  const token = process.env.PIPELINE_PYTHON_RUNNER_TOKEN

  if (!runnerUrl || !token || token.length < 32) return

  if (!URL.canParse(runnerUrl)) throw new TypeError('Invalid URL')

  const url = new URL(runnerUrl)
  url.pathname = '/artefacts/release'

  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ key: artefactKey, keep }),
    signal: AbortSignal.timeout(10_000),
  })

  if (!response.ok)
    throw new PipelinePythonError(
      `The Python runner did not release this run's files (${response.status}).`,
      'runner_unavailable',
    )
}

export async function executePythonTransform(
  input: PythonTransformInput,
): Promise<PythonTransformResult> {
  const runnerUrl = process.env.PIPELINE_PYTHON_RUNNER_URL
  const token = process.env.PIPELINE_PYTHON_RUNNER_TOKEN

  if (!runnerUrl || !token || token.length < 32)
    throw new PipelinePythonError(
      `${PYTHON_RUNNER_NOT_SET_UP} Ask an administrator to configure the Python runner.`,
      'runner_unavailable',
    )
  let url: URL

  try {
    url = new URL(runnerUrl)

    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.pathname !== '/' && url.pathname !== '')
    )
      throw new Error('invalid URL')
    url.pathname = '/execute'
  } catch {
    throw new PipelinePythonError(
      'The Python runner address is invalid.',
      'runner_unavailable',
    )
  }

  const body = serialize(input)
  let response: Response

  try {
    response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body,

      signal: AbortSignal.timeout(
        ((input.limits?.timeoutSeconds ?? EXECUTION_TIMEOUT_SECONDS) + 30) *
          1000,
      ),
    })
  } catch (error) {
    if (
      error instanceof Error &&
      ['TimeoutError', 'AbortError'].includes(error.name)
    )
      throw new PipelinePythonError(
        'Python execution timed out.',
        'transform_timed_out',
      )
    throw new PipelinePythonError(
      'Python runner is unavailable. Try again later.',
      'runner_unavailable',
    )
  }

  const logLimit = input.limits ? PLUGIN_LOG_BYTES : MAX_LOG_BYTES

  const { value, bytes: outputBytes } = await boundedJson(
    response,

    input.limits
      ? input.limits.bytes + PLUGIN_LOG_BYTES + 1024 * 1024
      : undefined,
  )

  const result = workerObjectSchema.catch({}).parse(value)

  if (!response.ok) {
    const error = z.string().safeParse(result.error)

    const message = error.success
      ? error.data.slice(0, 2000)
      : 'Python execution failed.'

    throw new PipelinePythonError(
      message,
      result.code === 'environment_not_ready' ||
        result.code === 'network_unavailable'
        ? result.code
        : response.status === 504
          ? 'transform_timed_out'
          : response.status === 503 || response.status === 401
            ? 'runner_unavailable'
            : 'transform_failed',
      failureDetail(result, logLimit),
    )
  }

  const runtime = z.string().regex(DIGEST_IMAGE).safeParse(result.runtime)

  if (!runtime.success)
    throw new PipelinePythonError(
      'Python runner did not report a pinned runtime.',
      'runner_unavailable',
    )

  if (input.runtime && input.runtime !== runtime.data)
    throw new PipelinePythonError(
      'The runner returned a different Python runtime than the pinned version.',
      'runner_unavailable',
    )

  const files = Array.isArray(result.files)
    ? result.files.map((entry) => {
        const file = z
          .object({ name: z.string(), size: z.number() })
          .safeParse(entry)

        if (!file.success)
          throw new PipelinePythonError(
            'Python runner reported a malformed file entry.',
          )

        return file.data
      })
    : []

  const measured = measureRows(result.rows, 'result', input.limits)

  const logBytes = Array.isArray(result.logs)
    ? Buffer.byteLength(
        result.logs
          .map((line) => (line === null ? '' : z.coerce.string().parse(line)))
          .join('\n'),
      )
    : 0

  const logs = z.array(z.string()).safeParse(result.logs)

  if (!logs.success || logBytes > logLimit)
    throw new PipelinePythonError(
      `Python log output is ${formatByteSize(logBytes)}, over the ${formatByteSize(logLimit)} limit.`,
      'output_too_large',
    )

  return {
    rows: pythonResultRowsSchema.parse(result.rows),
    logs: logs.data,
    runtime: runtime.data,
    environment: environmentSchema
      .optional()
      .catch(undefined)
      .parse(result.environment),
    files,
    usage: {
      inputBytes: Buffer.byteLength(body),
      outputBytes,
      rows: measured.rows,
      cells: measured.cells,
    },
  }
}

export interface PythonRuntimeInfo {
  runtime: string
  python?: string
  packages?: Record<string, string>
}

const RUNTIME_INFO_OK_MS = 5 * 60_000
const RUNTIME_INFO_FAILED_MS = 30_000

let runtimeInfoCache: {
  at: number
  ttl: number
  settled: Promise<PythonRuntimeInfo>
} | null = null

/** The runner can take ten seconds to answer when it has been idle, and every
 * pipeline page asks. Share one answer between callers for a few minutes. */
export function getPythonRuntimeInfo(): Promise<PythonRuntimeInfo> {
  const now = Date.now()

  if (runtimeInfoCache && now - runtimeInfoCache.at < runtimeInfoCache.ttl)
    return runtimeInfoCache.settled

  const entry = {
    at: now,
    ttl: RUNTIME_INFO_OK_MS,
    settled: fetchPythonRuntimeInfo(),
  }

  runtimeInfoCache = entry
  entry.settled.catch(() => {
    entry.ttl = RUNTIME_INFO_FAILED_MS
  })

  return entry.settled
}

/** Test hook: forget the shared runtime answer. */
export function resetPythonRuntimeInfoCache() {
  runtimeInfoCache = null
}

async function fetchPythonRuntimeInfo(): Promise<PythonRuntimeInfo> {
  const runnerUrl = process.env.PIPELINE_PYTHON_RUNNER_URL
  const token = process.env.PIPELINE_PYTHON_RUNNER_TOKEN

  if (!runnerUrl || !token || token.length < 32)
    throw new PipelinePythonError(
      PYTHON_RUNNER_NOT_SET_UP,
      'runner_unavailable',
    )

  try {
    const url = new URL(runnerUrl)

    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== '/'
    )
      throw new Error('invalid runner address')
    url.pathname = '/runtime'

    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    })

    const { value } = await boundedJson(response)

    const result = workerObjectSchema.catch({}).parse(value)
    const runtime = z.string().regex(DIGEST_IMAGE).safeParse(result.runtime)

    if (!response.ok || !runtime.success) throw new Error('runtime unavailable')
    const info: PythonRuntimeInfo = { runtime: runtime.data }
    const python = z.string().safeParse(result.python)
    const packages = readPackages(result.packages)

    if (python.success) info.python = python.data

    if (packages) info.packages = packages

    return info
  } catch {
    throw new PipelinePythonError(
      'Python runner is unavailable. Ask an administrator to configure the runtime.',
      'runner_unavailable',
    )
  }
}

export async function getPythonRuntime(): Promise<string> {
  // Runs pin the digest, so ask the runner rather than the shared answer.
  return (await fetchPythonRuntimeInfo()).runtime
}

export interface PythonEnvironmentStatus {
  id: string
  state: 'ready' | 'building' | 'failed' | 'missing'
  error?: string
  packages?: Record<string, string>
}

function runnerRequest(path: string, init: RequestInit): Promise<Response> {
  const runnerUrl = process.env.PIPELINE_PYTHON_RUNNER_URL
  const token = process.env.PIPELINE_PYTHON_RUNNER_TOKEN

  if (!runnerUrl || !token || token.length < 32)
    throw new PipelinePythonError(
      `${PYTHON_RUNNER_NOT_SET_UP} Ask an administrator to configure the Python runner.`,
      'runner_unavailable',
    )

  if (!URL.canParse(runnerUrl)) throw new TypeError('Invalid URL')

  const url = new URL(runnerUrl)
  url.pathname = path
  const headers = new Headers(init.headers)
  headers.set('Authorization', `Bearer ${token}`)

  return fetch(url, {
    ...init,
    redirect: 'error',
    headers,
    signal: AbortSignal.timeout(15_000),
  })
}

async function environmentAnswer(
  response: Response,
): Promise<PythonEnvironmentStatus> {
  const { value } = await boundedJson(response, 4 * 1024 * 1024)

  const result = workerObjectSchema.catch({}).parse(value)
  const id = z.string().safeParse(result.id)
  const error = z.string().safeParse(result.error)

  if (!response.ok || !id.success) {
    throw new PipelinePythonError(
      error.success
        ? error.data.slice(0, 2000)
        : 'Python runner is unavailable. Try again later.',
      'runner_unavailable',
    )
  }

  const status: PythonEnvironmentStatus = {
    id: id.data,
    state:
      result.state === 'ready' ||
      result.state === 'building' ||
      result.state === 'failed'
        ? result.state
        : 'missing',
  }

  const packages = readPackages(result.packages)

  if (error.success) status.error = error.data

  if (packages) status.packages = packages

  return status
}

export async function requestPythonEnvironment(
  requirements: string[],
): Promise<PythonEnvironmentStatus> {
  let response: Response

  try {
    response = await runnerRequest('/environments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requirements }),
    })
  } catch (error) {
    if (error instanceof PipelinePythonError) throw error
    throw new PipelinePythonError(
      'Python runner is unavailable. Try again later.',
      'runner_unavailable',
    )
  }

  return environmentAnswer(response)
}

export async function getPythonEnvironment(
  id: string,
): Promise<PythonEnvironmentStatus> {
  let response: Response

  try {
    response = await runnerRequest(`/environments/${id}`, { method: 'GET' })
  } catch (error) {
    if (error instanceof PipelinePythonError) throw error
    throw new PipelinePythonError(
      'Python runner is unavailable. Try again later.',
      'runner_unavailable',
    )
  }

  return environmentAnswer(response)
}
