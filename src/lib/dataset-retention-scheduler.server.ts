import { PooledClient } from '#/db/pool.server'
import type { QueryResultRow } from 'pg'

import { env } from '#/env.server'
import { logger } from './logger'
import { createBackgroundSweep } from './background-sweep.server'

export const DATASET_RETENTION_INTERVAL_MS = 6 * 60 * 60 * 1000

export const DATASET_PRUNE_BATCH_LIMIT = 100

interface QueryResult<T extends QueryResultRow> {
  rows: T[]
}

export interface RetentionConnection {
  query: <T extends QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<QueryResult<T>>
  end: () => Promise<void>
}

export interface DatasetRetentionDeps {
  connect: () => Promise<RetentionConnection>
}

interface PruneRow extends QueryResultRow {
  result: {
    prunedCount: number
    pruned: Array<{ datasetVersionId: string; rowsRemoved: number }>
  }
}

type RetentionLogFields = Record<string, string | number>

export interface RetentionLog {
  info: (message: string, fields: RetentionLogFields) => void
  warn: (message: string, fields: RetentionLogFields) => void
}

const defaultLog: RetentionLog = {
  info: (message, fields) => logger.info(message, fields),
  warn: (message, fields) => logger.warn(message, fields),
}

export async function sweepDatasetRetention(
  deps: DatasetRetentionDeps,
  limit: number = DATASET_PRUNE_BATCH_LIMIT,
): Promise<number> {
  const conn = await deps.connect()

  try {
    const { rows } = await conn.query<PruneRow>(
      `SELECT api.prune_dataset_versions($1) AS result`,
      [limit],
    )

    return rows.at(0)?.result.prunedCount ?? 0
  } finally {
    await conn.end()
  }
}

export function createDatasetRetentionTick(
  deps: DatasetRetentionDeps,
  limit: number = DATASET_PRUNE_BATCH_LIMIT,
  log: RetentionLog = defaultLog,
): () => Promise<void> {
  return async () => {
    const startedAt = Date.now()

    try {
      const prunedCount = await sweepDatasetRetention(deps, limit)
      log.info('dataset retention sweep complete', {
        prunedCount,
        durationMs: Date.now() - startedAt,
      })
    } catch (error) {
      log.warn('dataset retention sweep failed', {
        error: error instanceof Error ? error.message : String(error),
        durationMs: Date.now() - startedAt,
      })
    }
  }
}

const retentionSweep = createBackgroundSweep('dataset-retention')

export interface StartDatasetRetentionOptions {
  deps?: DatasetRetentionDeps
  intervalMs?: number
  log?: RetentionLog
}

export function startDatasetRetentionScheduler(
  options: StartDatasetRetentionOptions = {},
): void {
  const deps = options.deps ?? { connect: defaultConnect }
  const intervalMs = options.intervalMs ?? DATASET_RETENTION_INTERVAL_MS

  retentionSweep.start(
    createDatasetRetentionTick(deps, DATASET_PRUNE_BATCH_LIMIT, options.log),
    intervalMs,
  )
}

export function stopDatasetRetentionScheduler(): void {
  retentionSweep.stop()
}

async function defaultConnect(): Promise<RetentionConnection> {
  const client = new PooledClient({ connectionString: env.DATABASE_URL })
  await client.connect()

  return {
    query: async (text, values = []) => client.query(text, values),
    end: () => client.end(),
  }
}
