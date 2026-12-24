import type { z } from 'zod'

/** The person a job acts for. Their permissions, locks and audit trail apply. */
export interface JobActor {
  userId: string
  workspaceId: string
}

export interface JobClient {
  query: <T extends Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: T[]; rowCount?: number | null }>
}

export interface JobContext {
  jobId: string
  /** 0 on the first try, 1 on the first retry, and so on. */
  retryCount: number
  /** Aborted when the job is cancelled, times out or the worker stops. */
  signal: AbortSignal
  actor: JobActor | null
  /**
   * One short transaction as the person who started the job: row security,
   * record locks and the audit trail see them, exactly as if they had saved
   * it themselves. Keep each call small (a batch of rows, not a whole
   * import): every save in a workspace waits for its change counter until
   * the transaction commits.
   */
  asActor: <T>(work: (client: JobClient) => Promise<T>) => Promise<T>
  /** One transaction with the app's own login, for jobs no person started. */
  asSystem: <T>(work: (client: JobClient) => Promise<T>) => Promise<T>
}

/** How the queue treats a job's sends; see the pg-boss queue policies. */
export type JobPolicy = 'standard' | 'short' | 'singleton' | 'stately'

export interface JobDefinition<P> {
  /** Queue name: lowercase words joined by hyphens. */
  name: string
  payload: z.ZodType<P>
  /** Who may run it: `person` jobs need an actor when sent, `system` jobs never have one. */
  kind: 'person' | 'system'
  policy?: JobPolicy
  retryLimit?: number
  retryDelaySeconds?: number
  retryBackoff?: boolean
  /** Longest a single try may run before the queue gives it up. */
  expireInSeconds?: number
  /** Tries this worker runs at once. */
  concurrency?: number
  /** For `system` jobs: run on this cron schedule (server time zone UTC). */
  schedule?: { cron: string; tz?: string }
  run: (payload: P, context: JobContext) => Promise<void>
}

type JobSettings = Omit<JobDefinition<never>, 'payload' | 'run'>

/**
 * A job as the worker holds it: settings, plus a run that parses the stored
 * JSON payload with the job's own schema first. Lets one catalogue hold jobs
 * of every payload type.
 */
export interface CataloguedJob extends JobSettings {
  runStored: (
    payload: z.core.util.JSONType,
    context: JobContext,
  ) => Promise<void>
}

export function catalogued<P>(definition: JobDefinition<P>): CataloguedJob {
  const { payload, run, ...settings } = definition

  return {
    ...settings,
    runStored: async (stored, context) => run(payload.parse(stored), context),
  }
}

const JOB_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

/**
 * Declares a background job. A job may be cut off and tried again (a restart,
 * a timeout), so each step must be safe to repeat: save in short batches,
 * each its own `asActor` call, and record how far it got so a retry carries
 * on instead of starting over. Stop between batches when `signal` aborts.
 */
export function defineJob<P>(definition: JobDefinition<P>): JobDefinition<P> {
  if (!JOB_NAME.test(definition.name)) {
    throw new Error(
      `job name "${definition.name}" must be lowercase words joined by hyphens`,
    )
  }

  if (definition.schedule && definition.kind !== 'system') {
    throw new Error(
      `job "${definition.name}": only system jobs can run on a schedule`,
    )
  }

  return Object.freeze(definition)
}
