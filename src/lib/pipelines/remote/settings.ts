import { z } from 'zod'

export const REMOTE_QUEUE_RE = /^[a-z0-9][a-z0-9_.-]{0,62}$/

export const REMOTE_CONNECTION_RE = /^[a-z][a-z0-9-]{0,48}$/

export const REMOTE_SECRET_RE = /^[A-Za-z][A-Za-z0-9_]{0,48}$/

export const DEFAULT_REMOTE_SECRET = 'HPC_SUBMIT_KEY'

export const MIN_REMOTE_LIMIT_MINUTES = 1

export const MAX_REMOTE_LIMIT_MINUTES = 10_080
export const DEFAULT_REMOTE_LIMIT_MINUTES = 60
export const MAX_REMOTE_SCRIPT_LENGTH = 20_000

export const LAKE_TABLE_RE = /^[a-z][a-z0-9_]{0,62}$/
export const MAX_LAKE_TABLES = 10

export interface PipelineRemoteJob {
  connection: string

  queue: string

  secret?: string

  script: string

  limitMinutes: number
}

export interface PipelineLake {
  tables: string[]
}

export const emptyRemoteJob = (): PipelineRemoteJob => ({
  connection: '',
  queue: '',
  script: '',
  limitMinutes: DEFAULT_REMOTE_LIMIT_MINUTES,
})

export const emptyLake = (): PipelineLake => ({ tables: [] })

const remoteJobSchema = z.strictObject({
  connection: z.string(),
  queue: z.string(),
  secret: z.string().optional(),
  script: z.string(),
  limitMinutes: z.number(),
})

const lakeSchema = z.strictObject({ tables: z.array(z.string()) })

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A stored version is JSON of any shape until this parses it.
export function readRemoteJob(value: unknown): PipelineRemoteJob | null {
  const parsed = remoteJobSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A stored version is JSON of any shape until this parses it.
export function readLake(value: unknown): PipelineLake | null {
  const parsed = lakeSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function remoteJobProblem(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A stored version is JSON of any shape until this parses it.
  value: unknown,
): 'invalid' | 'connection' | 'queue' | 'secret' | 'script' | 'limit' | null {
  const job = readRemoteJob(value)

  if (!job) return 'invalid'

  if (!REMOTE_CONNECTION_RE.test(job.connection)) return 'connection'

  if (!REMOTE_QUEUE_RE.test(job.queue)) return 'queue'

  if (job.secret !== undefined && !REMOTE_SECRET_RE.test(job.secret))
    return 'secret'

  if (
    job.script.trim().length === 0 ||
    job.script.length > MAX_REMOTE_SCRIPT_LENGTH
  )
    return 'script'

  if (
    !Number.isInteger(job.limitMinutes) ||
    job.limitMinutes < MIN_REMOTE_LIMIT_MINUTES ||
    job.limitMinutes > MAX_REMOTE_LIMIT_MINUTES
  )
    return 'limit'

  return null
}

export function lakeProblem(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A stored version is JSON of any shape until this parses it.
  value: unknown,
): 'invalid' | 'none' | 'many' | 'name' | 'duplicate' | null {
  const lake = readLake(value)

  if (!lake) return 'invalid'

  if (lake.tables.length === 0) return 'none'

  if (lake.tables.length > MAX_LAKE_TABLES) return 'many'

  if (lake.tables.some((name) => !LAKE_TABLE_RE.test(name))) return 'name'

  if (new Set(lake.tables).size !== lake.tables.length) return 'duplicate'

  return null
}

export function formatLimit(minutes: number): string {
  if (minutes % 1440 === 0) {
    const days = minutes / 1440

    return days === 1 ? '1 day' : `${days} days`
  }

  if (minutes % 60 === 0) return `${minutes / 60} h`

  if (minutes > 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`

  return `${minutes} min`
}
