import { Client } from 'pg'
import type { QueryResultRow } from 'pg'

import { env } from '#/env.server'
import { SANDBOX_TYPES } from './pipeline-sandbox-types'

export interface SandboxQueryResult<T extends QueryResultRow> {
  rows: T[]
  fields?: Array<{ name: string; dataTypeID: number }>
}

/** A result column and the Postgres type the next step reads it back as. */
export interface SandboxColumn {
  name: string
  type: string
}

export interface SandboxConnection {
  query: <T extends QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<SandboxQueryResult<T>>

  backendPid: number
  end: () => Promise<void>
}

export interface SandboxSource {
  query: <T extends QueryResultRow>(
    text: string,
    values?: unknown[],
  ) => Promise<SandboxQueryResult<T>>
}

export type ConnectSandbox = () => Promise<SandboxConnection>

export class SandboxUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SandboxUnavailableError'
  }
}

const COPY_CHUNK_ROWS = 2_000

const WATCHDOG_GRACE_MS = 5_000

export const connectPipelineSandbox: ConnectSandbox = async () => {
  const connectionString = env.PIPELINE_SANDBOX_DATABASE_URL

  if (!connectionString) {
    throw new SandboxUnavailableError(
      'The pipeline SQL sandbox is not configured. Set PIPELINE_SANDBOX_DATABASE_URL to the pipeline_sandbox login.',
    )
  }

  const client = new Client({ connectionString, types: SANDBOX_TYPES })
  await client.connect()

  const pid = await client.query<{ pid: number }>(
    'SELECT pg_backend_pid() AS pid',
  )

  return {
    query: async (text, values = []) => client.query(text, values),
    backendPid: pid.rows[0].pid,
    end: () => client.end(),
  }
}

export function quoteSandboxIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`
}

export class SandboxSession {
  private conn: SandboxConnection | null = null
  private readonly loaded = new Set<string>()

  constructor(
    private readonly connect: ConnectSandbox,

    private readonly terminate?: (pid: number) => Promise<void>,
  ) {}

  private async session(): Promise<SandboxConnection> {
    if (!this.conn) this.conn = await this.connect()

    return this.conn
  }

  has(name: string): boolean {
    return this.loaded.has(name)
  }

  async copyTable(source: SandboxSource, name: string): Promise<void> {
    const sandbox = await this.session()
    const quoted = quoteSandboxIdentifier(name)

    const { rows: columns } = await source.query<{
      name: string
      type: string
    }>(
      `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type
         FROM pg_attribute a
        WHERE a.attrelid = to_regclass('pg_temp.' || quote_ident($1))
          AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY a.attnum`,
      [name],
    )

    await sandbox.query(`DROP TABLE IF EXISTS pg_temp.${quoted}`)
    await sandbox.query(
      `CREATE TEMP TABLE ${quoted} (${columns
        .map((c) => `${quoteSandboxIdentifier(c.name)} ${c.type}`)
        .join(', ')})`,
    )
    this.loaded.add(name)

    if (columns.length === 0) return

    const { rows } = await source.query<{ doc: string }>(
      `SELECT row_to_json(t)::text AS doc FROM pg_temp.${quoted} t`,
    )

    for (let i = 0; i < rows.length; i += COPY_CHUNK_ROWS) {
      const chunk = `[${rows
        .slice(i, i + COPY_CHUNK_ROWS)
        .map((r) => r.doc)
        .join(',')}]`

      await sandbox.query(
        `INSERT INTO pg_temp.${quoted}
           SELECT * FROM jsonb_populate_recordset(NULL::pg_temp.${quoted}, $1::jsonb)`,
        [chunk],
      )
    }
  }

  async run<T extends QueryResultRow>(
    statement: string,
    timeoutSeconds: number,
  ): Promise<{ rows: T[]; columns?: SandboxColumn[] }> {
    const sandbox = await this.session()
    await sandbox.query(`SET statement_timeout = '${timeoutSeconds}s'`)
    let watchdog: ReturnType<typeof setTimeout> | undefined

    if (this.terminate) {
      const terminate = this.terminate
      watchdog = setTimeout(
        () => void terminate(sandbox.backendPid).catch(() => {}),
        timeoutSeconds * 1000 + WATCHDOG_GRACE_MS,
      )
    }

    try {
      const { rows, fields } = await sandbox.query<T>(statement)

      if (!fields) return { rows }

      const named = await sandbox.query<SandboxColumn>(
        `SELECT name, format_type(oid, NULL) AS type
           FROM unnest($1::text[], $2::oid[]) WITH ORDINALITY AS f(name, oid, n)
          ORDER BY n`,
        [
          fields.map((field) => field.name),
          fields.map((field) => field.dataTypeID),
        ],
      )

      // Two columns of one name reach the rows as the last of them.
      const columns = new Map(named.rows.map((column) => [column.name, column]))

      return { rows, columns: [...columns.values()] }
    } catch (error) {
      await this.close()
      throw error
    } finally {
      if (watchdog) clearTimeout(watchdog)
    }
  }

  async close(): Promise<void> {
    const conn = this.conn
    this.conn = null
    this.loaded.clear()
    await conn?.end().catch(() => {})
  }
}
