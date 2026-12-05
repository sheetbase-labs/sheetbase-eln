import { Pool } from 'pg'
import type {
  PoolClient,
  QueryConfig,
  QueryConfigValues,
  QueryResult,
  QueryResultRow,
  Submittable,
} from 'pg'

import { logger } from '#/lib/logger'

const DEFAULT_POOL_MAX = 10

const pools = new Map<string, Pool>()

function poolMax(): number {
  const parsed = Number(process.env.DB_POOL_MAX)

  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_POOL_MAX
}

export interface PoolOptions {
  queryTimeoutMs?: number
}

export function getPool(
  connectionString: string,
  options: PoolOptions = {},
): Pool {
  const key = `${options.queryTimeoutMs ?? 0}|${connectionString}`
  const existing = pools.get(key)

  if (existing) return existing

  const config: ConstructorParameters<typeof Pool>[0] = {
    connectionString,
    max: poolMax(),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  }

  if (options.queryTimeoutMs) config.query_timeout = options.queryTimeoutMs

  const pool = new Pool(config)

  pool.on('error', (error) => {
    logger.warn('database pool connection error', { message: error.message })
  })
  pools.set(key, pool)

  return pool
}

const SESSION_STATE =
  /\bset\s+(session|role)\b|\breset\s+role\b|set_config\([^)]*,\s*false\s*\)|advisory_lock\(|\blisten\b/i

const TEMP_TABLE =
  /\bcreate\s+(?:(?:global|local)\s+)?(?:temp|temporary)\s+table\b/i

const ON_COMMIT_DROP = /\bon\s+commit\s+drop\b/i

const TX_OPEN = /^\s*(begin|start\s+transaction)\b/i

const TX_CLOSE =
  /^\s*(?:commit|end|rollback(?!\s+(?:(?:transaction|work)\s+)?to\b))\b/i

type QueryCallback = (error: Error, result: QueryResult<QueryResultRow>) => void

type QueryArguments = [
  queryTextOrConfig: string | QueryConfig | Submittable,
  valuesOrCallback?: QueryConfigValues<never[]> | QueryCallback,
  callback?: QueryCallback,
]

export class PooledClient {
  private client: PoolClient | null = null
  private dirty = false
  private inTransaction = false
  private readonly pool: Pool

  constructor(config: { connectionString: string; query_timeout?: number }) {
    this.pool = getPool(config.connectionString, {
      queryTimeoutMs: config.query_timeout,
    })
  }

  async connect(): Promise<void> {
    if (this.client) return
    this.client = await this.pool.connect()
  }

  // SAFETY: The public query overloads constrain callers; the wrapper forwards

  readonly query = ((...args: QueryArguments) => {
    const client = this.client

    if (!client) return Promise.reject(new Error('Client is not connected'))
    const first = args[0]

    // SAFETY: Query overloads accept SQL strings or configs/Submittable

    const text =
      first instanceof Object ? ('text' in first ? first.text : '') : first

    if (
      (SESSION_STATE.test(text) && !/set\s+local\b/i.test(text)) ||
      (TEMP_TABLE.test(text) && !ON_COMMIT_DROP.test(text))
    ) {
      this.dirty = true
    }

    if (TX_OPEN.test(text)) this.inTransaction = true
    else if (TX_CLOSE.test(text)) this.inTransaction = false

    // SAFETY: The wrapper forwards the caller's own argument tuple to the same client, so PoolClient's overloads accept it unchanged.
    const forward = client.query.bind(client) as (
      ...forwarded: QueryArguments
    ) => QueryResult<QueryResultRow> | void

    return forward(...args)
  }) as PoolClient['query']

  async end(): Promise<void> {
    const client = this.client

    if (!client) return
    this.client = null
    client.release(this.dirty || this.inTransaction)
  }
}
