import { z } from 'zod'

import type { ConnectorWire } from '../types'
import type {
  ConnectorAdapterContext,
  ConnectorImportRequest,
  EnterpriseConnectorAdapter,
} from './adapter'
import { parseTrinoConfig } from './config-validation'
import { serverConnectorRunObservability } from '../observability.server'
import {
  ConnectorExecutionError,
  boundedErrorMessage,
  rowLimitMessage,
} from './errors'
import { safeOutboundFetch } from './host-policy.server'
import { ingestExternalPayload } from '../tabular-ingestion'
import { sha256Hex } from '../digest'
import { headerWithUnit } from '#/lib/import/parquet'
import type {
  PostgresColumnDescriptor,
  PostgresDiscoveryResult,
  PostgresTableDescriptor,
  TrinoConnectorConfig,
} from './types'

export const TRINO_PARSER_IDENTITY = 'sheetbase.trino-table@1'

const SYSTEM_SCHEMAS = new Set(['information_schema'])

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/

const MAX_PAGE_BYTES = 64 * 1024 * 1024

const REQUEST_TIMEOUT_MS = 60_000

const MAX_POLLS = 100_000

/** One cell of a Trino result page: the JSON the server sent. */
type TrinoCell =
  | string
  | number
  | boolean
  | null
  | undefined
  | TrinoCell[]
  | { [key: string]: TrinoCell }

const trinoCellSchema: z.ZodType<TrinoCell> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(trinoCellSchema),
    z.record(z.string(), trinoCellSchema),
  ]),
)

const statementSchema = z.object({
  id: z.string().optional(),
  nextUri: z.string().optional(),
  columns: z.array(z.object({ name: z.string(), type: z.string() })).optional(),
  data: z.array(z.array(trinoCellSchema)).optional(),
  error: z
    .object({
      message: z.string().optional(),
      errorName: z.string().optional(),
    })
    .optional(),
})

interface TrinoResult {
  columns: Array<{ name: string; type: string }>
  rows: TrinoCell[][]
  /** True when the query had more rows than `rowCap`; the query was cancelled. */
  truncated: boolean
}

function quote(name: string): string {
  if (!NAME.test(name)) {
    throw new ConnectorExecutionError(
      'query_failed',
      'Source names must be plain letters, numbers and underscores.',
    )
  }

  return `"${name}"`
}

function literal(value: string): string {
  return `'${value.replaceAll("'", "''")}'`
}

function baseUrl(source: TrinoConnectorConfig): URL {
  return new URL(
    `${source.tls ? 'https' : 'http'}://${source.host}:${source.port}`,
  )
}

function headersFor(
  source: TrinoConnectorConfig,
  secrets: Record<string, string>,
): Headers {
  const headers = new Headers({
    'X-Trino-User': secrets['username'] ?? 'sheetbase',
    'X-Trino-Source': 'sheetbase',
    'X-Trino-Catalog': source.catalog,
    'X-Trino-Client-Tags': 'sheetbase-import',
    // Without this, Trino's JSON protocol cuts timestamps to milliseconds.
    'X-Trino-Client-Capabilities': 'PARAMETRIC_DATETIME',
  })

  const password = secrets['password']

  if (password) {
    if (!source.tls) {
      throw new ConnectorExecutionError(
        'invalid_destination',
        'A Trino password is only sent over TLS. Turn on “Use TLS” on this connector.',
      )
    }

    headers.set(
      'Authorization',
      `Basic ${Buffer.from(`${secrets['username'] ?? ''}:${password}`).toString('base64')}`,
    )
  }

  return headers
}

function mapTrinoError(cause: unknown): ConnectorExecutionError {
  if (cause instanceof ConnectorExecutionError) return cause

  const message = boundedErrorMessage(cause)

  if (/ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|timed out|aborted/i.test(message)) {
    return new ConnectorExecutionError(
      'connection_failed',
      'Could not reach the Trino server. Check the host, port and whether it uses TLS.',
    )
  }

  return new ConnectorExecutionError('query_failed', message)
}

/**
 * Runs one statement over Trino's HTTP protocol and follows every page of the
 * answer. It stops, and cancels the query, only when it holds more than
 * `rowCap` rows, and says so: it never hands back a silently cut result.
 */
export async function runTrino(
  source: TrinoConnectorConfig,
  secrets: Record<string, string>,
  sql: string,
  rowCap: number,
): Promise<TrinoResult> {
  const base = baseUrl(source)
  const headers = headersFor(source, secrets)

  const columns: TrinoResult['columns'] = []
  const rows: TrinoCell[][] = []

  const call = async (url: string, init: { method: string; body?: string }) => {
    const response = await safeOutboundFetch(url, {
      method: init.method,
      headers,
      body: init.body,
      maxResponseBytes: MAX_PAGE_BYTES,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })

    if (response.status === 401 || response.status === 403) {
      throw new ConnectorExecutionError(
        'authentication_failed',
        'Trino refused the user name or password.',
      )
    }

    if (!response.ok) {
      throw new ConnectorExecutionError(
        'query_failed',
        `Trino answered ${response.status}.`,
      )
    }

    return statementSchema.parse(await response.json())
  }

  let page = await call(`${base.origin}/v1/statement`, {
    method: 'POST',
    body: sql,
  })

  for (let poll = 0; poll < MAX_POLLS; poll += 1) {
    if (page.error) {
      throw new ConnectorExecutionError(
        'query_failed',
        page.error.message ??
          page.error.errorName ??
          'Trino rejected the query.',
      )
    }

    if (page.columns && columns.length === 0) columns.push(...page.columns)

    for (const row of page.data ?? []) rows.push(row)

    if (rows.length > rowCap) {
      if (page.nextUri) {
        await call(page.nextUri, { method: 'DELETE' }).catch(() => undefined)
      }

      return { columns, rows: rows.slice(0, rowCap), truncated: true }
    }

    if (!page.nextUri) return { columns, rows, truncated: false }

    // Follow only the server we were pointed at, never an address it names.
    if (new URL(page.nextUri).origin !== base.origin) {
      throw new ConnectorExecutionError(
        'query_failed',
        'Trino answered with a link to a different server. Set the connector to the address Trino advertises, or put it behind a proxy that rewrites it.',
      )
    }

    page = await call(page.nextUri, { method: 'GET' })
  }

  throw new ConnectorExecutionError(
    'query_failed',
    'The Trino query did not finish.',
  )
}

function cellString(value: TrinoCell): string {
  const scalar = z.union([z.string(), z.number(), z.boolean()]).safeParse(value)

  return scalar.success ? String(scalar.data) : ''
}

function cellText(type: string, value: TrinoCell): string | null {
  if (value === null || value === undefined) return null

  const asString = z.string().safeParse(value)

  if (asString.success) {
    if (/^timestamp/i.test(type))
      return asString.data.replace(' ', 'T').replace(/ UTC$/, 'Z')

    return asString.data
  }

  const scalar = z.union([z.number(), z.boolean()]).safeParse(value)

  if (scalar.success) return String(scalar.data)

  return JSON.stringify(value)
}

function assertAllowed(
  source: TrinoConnectorConfig,
  schema: string,
  table: string,
) {
  quote(schema)
  quote(table)

  if (
    source.allowedSchemas?.length &&
    !source.allowedSchemas.includes(schema)
  ) {
    throw new ConnectorExecutionError(
      'source_forbidden',
      'That schema is not exposed by this connector.',
    )
  }

  if (
    source.allowedTables?.length &&
    !source.allowedTables.includes(`${schema}.${table}`)
  ) {
    throw new ConnectorExecutionError(
      'source_forbidden',
      'That table is not on this connector’s allowlist.',
    )
  }
}

async function listSchemas(
  source: TrinoConnectorConfig,
  secrets: Record<string, string>,
): Promise<string[]> {
  const result = await runTrino(
    source,
    secrets,
    `SELECT schema_name FROM ${quote(source.catalog)}.information_schema.schemata ORDER BY schema_name`,
    10_000,
  )

  const allowed = new Set(source.allowedSchemas ?? [])

  return result.rows
    .map((row) => cellString(row[0]))
    .filter((name) => !SYSTEM_SCHEMAS.has(name))
    .filter((name) => allowed.size === 0 || allowed.has(name))
}

async function describeColumns(
  source: TrinoConnectorConfig,
  secrets: Record<string, string>,
  schema: string,
  table: string,
): Promise<Array<PostgresColumnDescriptor & { comment: string | null }>> {
  const result = await runTrino(
    source,
    secrets,
    `SHOW COLUMNS FROM ${quote(source.catalog)}.${quote(schema)}.${quote(table)}`,
    10_000,
  )

  // Column, Type, Extra, Comment
  return result.rows.map((row) => ({
    name: cellString(row[0]),
    dataType: cellString(row[1]),
    nullable: true,
    comment: z.string().catch('').parse(row[3]) || null,
  }))
}

const selectorSchema = z.object({
  schema: z.string().catch(''),
  table: z.string().catch(''),
  snapshotId: z
    .union([z.string(), z.number()])
    .optional()
    .transform((value) => (value === undefined ? '' : String(value)))
    .pipe(z.string().regex(/^\d{0,19}$/))
    .catch(''),
})

async function readTable(
  source: TrinoConnectorConfig,
  secrets: Record<string, string>,
  selector: ConnectorWire['config'],
  rowCap: number,
) {
  const { schema, table, snapshotId } = selectorSchema.parse(selector)

  assertAllowed(source, schema, table)

  const described = await describeColumns(source, secrets, schema, table)

  if (described.length === 0) {
    throw new ConnectorExecutionError(
      'preview_failed',
      'No readable columns were found for that table.',
    )
  }

  const select = described.map((column) => quote(column.name)).join(', ')

  const asOf = snapshotId ? ` FOR VERSION AS OF ${snapshotId}` : ''

  const result = await runTrino(
    source,
    secrets,
    `SELECT ${select} FROM ${quote(source.catalog)}.${quote(schema)}.${quote(table)}${asOf} LIMIT ${rowCap + 1}`,
    rowCap,
  )

  const headers = described.map((column) =>
    headerWithUnit(column.name, new Map([['comment', column.comment ?? '']])),
  )

  const types = described.map((column) => column.dataType)

  const rows = result.rows.map((row) =>
    Object.fromEntries(
      headers.map((header, i) => [header, cellText(types[i] ?? '', row[i])]),
    ),
  )

  return { columns: headers, rows, truncated: result.truncated }
}

export const trinoAdapter: EnterpriseConnectorAdapter<TrinoConnectorConfig> = {
  id: 'trino',
  requiredSecrets: ['username'],
  optionalSecrets: ['password'],

  parseConfig: parseTrinoConfig,

  async testConnection(context, source) {
    try {
      const schemas = await listSchemas(source, context.secrets)

      return {
        detail: {
          host: source.host,
          catalog: source.catalog,
          tls: source.tls,
          schemas: schemas.length,
        },
      }
    } catch (error) {
      throw mapTrinoError(error)
    }
  },

  async discover(context, source, query): Promise<PostgresDiscoveryResult> {
    const schema = z.string().catch('').parse(query['schema'])

    try {
      const schemas = await listSchemas(source, context.secrets)

      if (!schema) return { schemas, tables: [] }

      if (!schemas.includes(schema)) {
        throw new ConnectorExecutionError(
          'source_forbidden',
          'That schema is not exposed by this connector.',
        )
      }

      const found = await runTrino(
        source,
        context.secrets,
        `SELECT table_name, table_type FROM ${quote(source.catalog)}.information_schema.tables WHERE table_schema = ${literal(schema)} ORDER BY table_name`,
        10_000,
      )

      const allowedTables = new Set(source.allowedTables ?? [])

      const names = found.rows
        .map((row) => ({ name: cellString(row[0]), view: row[1] === 'VIEW' }))
        .filter(
          (entry) =>
            allowedTables.size === 0 ||
            allowedTables.has(`${schema}.${entry.name}`),
        )

      const tables: PostgresTableDescriptor[] = []

      for (const entry of names) {
        const columns = await describeColumns(
          source,
          context.secrets,
          schema,
          entry.name,
        )

        tables.push({
          schema,
          name: entry.name,
          kind: entry.view ? 'view' : 'table',
          columns: columns.map(({ comment: _comment, ...column }) => column),
        })
      }

      return { schemas, tables }
    } catch (error) {
      throw mapTrinoError(error)
    }
  },

  async preview(context, source, selector) {
    try {
      const read = await readTable(
        source,
        context.secrets,
        selector,
        context.limits.previewRows,
      )

      return {
        columns: read.columns,
        rows: read.rows,
        truncated: read.truncated,
      }
    } catch (error) {
      throw mapTrinoError(error)
    }
  },

  async ingest(
    context: ConnectorAdapterContext,
    source: TrinoConnectorConfig,
    request: ConnectorImportRequest<ConnectorWire['config']>,
  ) {
    const selector = selectorSchema.parse(request.source)

    const selectorSource = {
      kind: 'trino_table',
      host: source.host,
      port: source.port,
      catalog: source.catalog,
      schema: selector.schema,
      table: selector.table,
      snapshotId: selector.snapshotId || null,
    }

    return ingestExternalPayload(context.client, {
      workspaceId: context.workspaceId,
      connectorId: context.connector.id,
      connectorType: 'database',
      observability: serverConnectorRunObservability,
      parserIdentity: TRINO_PARSER_IDENTITY,
      sheetName: `${selector.schema}.${selector.table}`,
      selectorSource,
      resolveContent: async (log) => {
        await log(
          'source',
          `Reading ${selector.schema}.${selector.table} from catalog ${source.catalog}${selector.snapshotId ? ` as of snapshot ${selector.snapshotId}` : ''}.`,
        )

        let read: Awaited<ReturnType<typeof readTable>>

        try {
          read = await readTable(
            source,
            context.secrets,
            request.source,
            context.limits.importRows,
          )
        } catch (error) {
          throw mapTrinoError(error)
        }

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
      resultKind: 'trino_import',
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
