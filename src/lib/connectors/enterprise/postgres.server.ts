import { Client } from 'pg'
import { z } from 'zod'
import { pipelineJsonValueSchema } from '#/lib/pipelines/types'
import type { ConnectorWire } from '../types'

import {
  POSTGRES_SYSTEM_SCHEMAS as SYSTEM_SCHEMAS,
  parsePostgresConfig,
  quoteIdentifier,
} from './config-validation'
import type {
  ConnectorAdapterContext,
  ConnectorImportRequest,
  EnterpriseConnectorAdapter,
} from './adapter'
import { serverConnectorRunObservability } from '../observability.server'
import {
  ConnectorExecutionError,
  boundedErrorMessage,
  rowLimitMessage,
} from './errors'
import { ingestExternalPayload } from '../tabular-ingestion'
import { headerWithUnit } from '#/lib/import/parquet'
import { sha256Hex } from '../digest'
import type {
  PostgresColumnDescriptor,
  PostgresConnectorConfig,
  PostgresDiscoveryResult,
  PostgresTableDescriptor,
} from './types'

export const POSTGRES_PARSER_IDENTITY = 'sheetbase.postgres-table@1'

export { parsePostgresConfig, quoteIdentifier } from './config-validation'

async function connect(
  source: PostgresConnectorConfig,
  secrets: Record<string, string>,
): Promise<Client> {
  const username = secrets['username'] ?? ''
  const password = secrets['password'] ?? ''

  const client = new Client({
    host: source.host,
    port: source.port,
    database: source.database,
    user: username,
    password,
    ssl:
      source.sslMode === 'disable'
        ? false
        : {
            rejectUnauthorized: source.sslMode === 'require' ? true : false,
          },
    options: `-c default_transaction_read_only=on`,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 30_000,
  })

  try {
    await client.connect()
  } catch (error) {
    await client.end().catch(() => {})
    throw mapPostgresError(error)
  }

  await client
    .query('SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY')
    .catch(() => {})

  return client
}

function mapPostgresError(cause: unknown): ConnectorExecutionError {
  const decoded = z.object({ code: z.string().optional() }).safeParse(cause)
  const code = decoded.success ? (decoded.data.code ?? '') : ''
  const message = boundedErrorMessage(cause)

  if (/password authentication failed|role .* does not exist/i.test(message)) {
    return new ConnectorExecutionError(
      'authentication_failed',
      'The stored credentials were rejected by the source database.',
    )
  }

  if (/ECONNREFUSED|ETIMEDOUT|ENOTFOUND|getaddrinfo/i.test(message)) {
    return new ConnectorExecutionError(
      'connection_failed',
      'The source database could not be reached.',
    )
  }

  if (code === '28P01' || code === '42501') {
    return new ConnectorExecutionError(
      'source_forbidden',
      'The source database denied access to the requested metadata.',
    )
  }

  return new ConnectorExecutionError('query_failed', message)
}

const IDENTIFIER = /^[a-zA-Z_][a-zA-Z0-9_$]*$/

export function assertSourceAllowed(
  source: PostgresConnectorConfig,
  schema: string,
  table: string,
): void {
  if (!IDENTIFIER.test(schema) || !IDENTIFIER.test(table)) {
    throw new ConnectorExecutionError(
      'query_failed',
      'Source identifiers must be plain PostgreSQL identifiers (no quotes or whitespace).',
    )
  }

  if (
    source.allowedSchemas &&
    source.allowedSchemas.length > 0 &&
    !source.allowedSchemas.includes(schema)
  ) {
    throw new ConnectorExecutionError(
      'source_forbidden',
      'That schema is not exposed by this connector.',
    )
  }

  if (
    source.allowedTables &&
    source.allowedTables.length > 0 &&
    !source.allowedTables.includes(`${schema}.${table}`)
  ) {
    throw new ConnectorExecutionError(
      'source_forbidden',
      'That table is not on this connector’s allowlist.',
    )
  }
}

function schemaFilter(source: PostgresConnectorConfig): string[] {
  if (source.allowedSchemas && source.allowedSchemas.length > 0) {
    return source.allowedSchemas
  }

  return []
}

async function listSchemas(
  client: Client,
  source: PostgresConnectorConfig,
): Promise<string[]> {
  const result = await client.query<{ schema_name: string }>(
    `SELECT schema_name FROM information_schema.schemata ORDER BY schema_name`,
  )

  const allowed = new Set(schemaFilter(source))

  return result.rows
    .map((row) => row.schema_name)
    .filter((name) => !SYSTEM_SCHEMAS.has(name))
    .filter((name) => allowed.size === 0 || allowed.has(name))
}

async function listTables(
  client: Client,
  schema: string,
): Promise<PostgresTableDescriptor[]> {
  if (!IDENTIFIER.test(schema)) return []

  const result = await client.query<{
    table_name: string
    table_type: string
  }>(
    `SELECT table_name, table_type
       FROM information_schema.tables
      WHERE table_schema = $1
      ORDER BY table_name`,
    [schema],
  )

  return result.rows.map((row): PostgresTableDescriptor => ({
    schema,
    name: row.table_name,
    kind: row.table_type === 'VIEW' ? 'view' : 'table',
    columns: [],
  }))
}

async function listColumns(
  client: Client,
  schema: string,
  table: string,
): Promise<PostgresColumnDescriptor[]> {
  if (!IDENTIFIER.test(schema) || !IDENTIFIER.test(table)) return []

  const result = await client.query<{
    column_name: string
    data_type: string
    is_nullable: string
  }>(
    `SELECT column_name, data_type, is_nullable
       FROM information_schema.columns
      WHERE table_schema = $1 AND table_name = $2
      ORDER BY ordinal_position`,
    [schema, table],
  )

  return result.rows.map((row) => ({
    name: row.column_name,
    dataType: row.data_type,
    nullable: row.is_nullable === 'YES',
  }))
}

interface SourceRows {
  columns: string[]
  rows: Array<Record<string, string | null>>
  truncated: boolean
}

type PostgresValue =
  | string
  | number
  | boolean
  | bigint
  | null
  | undefined
  | Date
  | Buffer
  | PostgresValue[]
  | { [key: string]: PostgresValue }

const postgresPrimitiveSchema = z.union([
  z.string(),
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
  z.boolean(),
  z.bigint(),
])

const sourceSelectorSchema = z.object({
  schema: z.string().catch(''),
  table: z.string().catch(''),
  columns: z
    .array(pipelineJsonValueSchema)
    .transform((entries) =>
      entries.flatMap((entry) => {
        const parsed = z.string().safeParse(entry)

        return parsed.success ? [parsed.data] : []
      }),
    )
    .optional()
    .catch(undefined),
})

async function columnComments(
  client: Client,
  schema: string,
  table: string,
): Promise<Map<string, string>> {
  const result = await client.query<{ name: string; comment: string }>(
    `SELECT a.attname AS name, d.description AS comment
       FROM pg_catalog.pg_attribute a
       JOIN pg_catalog.pg_description d
         ON d.objoid = a.attrelid AND d.objsubid = a.attnum
      WHERE a.attrelid = to_regclass($1) AND a.attnum > 0 AND NOT a.attisdropped`,
    [`${quoteIdentifier(schema)}.${quoteIdentifier(table)}`],
  )

  return new Map(result.rows.map((row) => [row.name, row.comment]))
}

async function readRows(
  source: PostgresConnectorConfig,
  secrets: Record<string, string>,
  selector: ConnectorWire['config'],
  rowCap: number,
  hardCap: boolean,
): Promise<SourceRows> {
  const {
    schema,
    table,
    columns: selectedColumns,
  } = sourceSelectorSchema.parse(selector)

  assertSourceAllowed(source, schema, table)

  const client = await connect(source, secrets)

  try {
    const columns = await listColumns(client, schema, table)
    const requested = selectedColumns ? new Set(selectedColumns) : null

    const usable = requested
      ? columns.filter((column) => requested.has(column.name))
      : columns

    if (usable.length === 0) {
      throw new ConnectorExecutionError(
        'preview_failed',
        'No readable columns were found for that table.',
      )
    }

    const columnSql = usable
      .map((column) => quoteIdentifier(column.name))
      .join(', ')

    const tableSql = `${quoteIdentifier(schema)}.${quoteIdentifier(table)}`

    const limit = rowCap + (hardCap ? 1 : 0)

    const result = await client.query<Record<string, PostgresValue>>(
      `SELECT ${columnSql} FROM ${tableSql} LIMIT ${limit}`,
    )

    // A unit written in a column's comment ("unit: mg") travels with the column, so the
    // import checks it the way it checks a unit in a file's header.
    const comments = await columnComments(client, schema, table)

    const headerOf = (name: string) =>
      headerWithUnit(name, new Map([['comment', comments.get(name) ?? '']]))

    const rows = result.rows.slice(0, rowCap).map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([key, value]) => {
          const header = headerOf(key)

          if (value === null || value === undefined) return [header, null]

          if (value instanceof Date) return [header, value.toISOString()]

          const primitive = postgresPrimitiveSchema.safeParse(value)

          return [
            header,
            primitive.success ? String(primitive.data) : JSON.stringify(value),
          ]
        }),
      ),
    )

    return {
      columns: usable.map((column) => headerOf(column.name)),
      rows,
      truncated: hardCap && result.rows.length > rowCap,
    }
  } catch (error) {
    if (error instanceof ConnectorExecutionError) throw error
    throw mapPostgresError(error)
  } finally {
    await client.end().catch(() => {})
  }
}

export const postgresAdapter: EnterpriseConnectorAdapter<PostgresConnectorConfig> =
  {
    id: 'postgres',
    requiredSecrets: ['username', 'password'],

    parseConfig: parsePostgresConfig,

    async testConnection(
      context: ConnectorAdapterContext,
      source: PostgresConnectorConfig,
    ) {
      const client = await connect(source, context.secrets)

      try {
        const probe = await client.query<{ ok: number }>('SELECT 1 AS ok')

        if (Number(probe.rows[0]?.ok) !== 1) {
          throw new ConnectorExecutionError(
            'connection_failed',
            'The source database did not answer the connection probe.',
          )
        }

        const schemas = await listSchemas(client, source)

        return {
          detail: {
            host: source.host,
            database: source.database,
            sslMode: source.sslMode,
            schemas: schemas.length,
          },
        }
      } catch (error) {
        if (error instanceof ConnectorExecutionError) throw error
        throw mapPostgresError(error)
      } finally {
        await client.end().catch(() => {})
      }
    },

    async discover(context, source, query): Promise<PostgresDiscoveryResult> {
      const schema = z.string().catch('').parse(query['schema'])
      const client = await connect(source, context.secrets)

      try {
        const schemas = await listSchemas(client, source)

        if (schema) {
          if (!schemas.includes(schema)) {
            throw new ConnectorExecutionError(
              'source_forbidden',
              'That schema is not exposed by this connector.',
            )
          }

          const tables = await listTables(client, schema)
          const allowedTables = new Set(source.allowedTables ?? [])

          const visible = allowedTables.size
            ? tables.filter((table) =>
                allowedTables.has(`${schema}.${table.name}`),
              )
            : tables

          for (const descriptor of visible) {
            descriptor.columns = await listColumns(
              client,
              schema,
              descriptor.name,
            )
          }

          return { schemas, tables: visible }
        }

        return { schemas, tables: [] }
      } catch (error) {
        if (error instanceof ConnectorExecutionError) throw error
        throw mapPostgresError(error)
      } finally {
        await client.end().catch(() => {})
      }
    },

    async preview(context, source, selector) {
      const rows = await readRows(
        source,
        context.secrets,
        selector,
        context.limits.previewRows,
        true,
      )

      return {
        columns: rows.columns,
        rows: rows.rows,
        truncated: rows.truncated,
      }
    },

    async ingest(
      context: ConnectorAdapterContext,
      source: PostgresConnectorConfig,
      request: ConnectorImportRequest<ConnectorWire['config']>,
    ) {
      const schema = z.string().catch('').parse(request.source['schema'])
      const table = z.string().catch('').parse(request.source['table'])

      const selectorSource = {
        kind: 'postgres_table',
        host: source.host,
        port: source.port,
        database: source.database,
        schema,
        table,
      }

      return ingestExternalPayload(context.client, {
        workspaceId: context.workspaceId,
        connectorId: context.connector.id,
        connectorType: 'database',
        observability: serverConnectorRunObservability,
        parserIdentity: POSTGRES_PARSER_IDENTITY,
        sheetName: `${schema}.${table}`,
        selectorSource,
        resolveContent: async (log) => {
          await log(
            'source',
            `Reading ${schema}.${table} from ${source.database} (bounded).`,
          )

          const read = await readRows(
            source,
            context.secrets,
            request.source,
            context.limits.importRows,
            true,
          )

          if (read.truncated) {
            throw new ConnectorExecutionError(
              'row_limit_exceeded',
              rowLimitMessage(context.limits.importRows),
            )
          }

          if (read.rows.length === 0) {
            throw new ConnectorExecutionError(
              'no_rows',
              'The selected source returned no rows.',
            )
          }

          const contentSha256 = await sha256Hex(JSON.stringify(read.rows))

          return {
            payload: {
              headers: read.columns,

              rows: read.rows.map((row) =>
                Object.fromEntries(
                  read.columns.map((column) => [column, row[column] ?? '']),
                ),
              ),
              metadata: {},
              warnings: [],
            },
            source: {
              ...selectorSource,
              columns: read.columns,
              contentSha256,
            },
            contentSha256,
          }
        },

        target: request.target,
        mappings: request.mappings,
        resultKind: 'postgres_import',
      }).then((result) => ({
        runId: result.runId,
        attempt: result.attempt,
        alreadyCompleted: result.alreadyCompleted,
        rowCount: result.rowCount,
        datasetId: result.datasetId,
        datasetRevision: result.datasetRevision,
      }))
    },
  }
