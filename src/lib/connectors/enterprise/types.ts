import { z } from 'zod'
import { pipelineJsonObjectSchema } from '#/lib/pipelines/types'
import { IMPORT_ROW_LIMIT } from '#/lib/import-parse'
import type { ConnectorWire } from '../types'

export interface S3ConnectorConfig {
  endpoint?: string
  region?: string
  bucket: string

  prefix?: string

  forcePathStyle?: boolean
}

export interface PostgresConnectorConfig {
  host: string
  port: number
  database: string

  sslMode: 'disable' | 'prefer' | 'require'

  allowedSchemas?: string[]

  allowedTables?: string[]
}

export const S3_SECRET_NAMES = [
  'access_key_id',
  'secret_access_key',
  'session_token',
] as const

export const POSTGRES_SECRET_NAMES = ['username', 'password'] as const

export interface TrinoConnectorConfig {
  host: string
  port: number

  /** The Trino catalogue to read, for example the Iceberg one. */
  catalog: string

  tls: boolean

  allowedSchemas?: string[]

  allowedTables?: string[]
}

/** The user name is required. A password is optional and only sent over TLS. */
export const TRINO_SECRET_NAMES = ['username'] as const

export type EnterpriseAdapterId = 's3' | 'postgres' | 'trino'

export function enterpriseAdapterId(
  connector: ConnectorWire,
): EnterpriseAdapterId | null {
  const adapter = connector.config['adapter']

  if (adapter === 's3' && connector.connector_type === 'storage') return 's3'

  if (adapter === 'postgres' && connector.connector_type === 'database') {
    return 'postgres'
  }

  if (adapter === 'trino' && connector.connector_type === 'database') {
    return 'trino'
  }

  return null
}

export const testConnectionResultSchema = z.object({
  ok: z.boolean(),

  summary: z.string().optional(),
  detail: pipelineJsonObjectSchema.optional(),
})

export type TestConnectionResult = z.infer<typeof testConnectionResultSchema>

const s3ObjectDescriptorSchema = z.object({
  key: z.string(),
  byteSize: z.number(),
  lastModified: z.string().nullable(),
  contentType: z.string().nullable(),

  versionId: z.string().nullable(),

  etag: z.string().nullable(),
})

export type S3ObjectDescriptor = z.infer<typeof s3ObjectDescriptorSchema>

export const s3DiscoveryPageSchema = z.object({
  objects: z.array(s3ObjectDescriptorSchema),

  continuationToken: z.string().nullable(),
})

export type S3DiscoveryPage = z.infer<typeof s3DiscoveryPageSchema>

const postgresColumnDescriptorSchema = z.object({
  name: z.string(),
  dataType: z.string(),
  nullable: z.boolean(),
})

export type PostgresColumnDescriptor = z.infer<
  typeof postgresColumnDescriptorSchema
>

const postgresTableDescriptorSchema = z.object({
  schema: z.string(),
  name: z.string(),
  kind: z.enum(['table', 'view']),
  columns: z.array(postgresColumnDescriptorSchema),
})

export type PostgresTableDescriptor = z.infer<
  typeof postgresTableDescriptorSchema
>

export const postgresDiscoveryResultSchema = z.object({
  schemas: z.array(z.string()),
  tables: z.array(postgresTableDescriptorSchema),
})

export type PostgresDiscoveryResult = z.infer<
  typeof postgresDiscoveryResultSchema
>

export const connectorPreviewResultSchema = z.object({
  columns: z.array(z.string()),
  rows: z.array(
    z.custom<Record<string, string | null>>((value) => {
      const parsed = pipelineJsonObjectSchema.safeParse(value)

      return (
        parsed.success &&
        Object.values(parsed.data).every(
          (cell) => z.string().nullable().safeParse(cell).success,
        )
      )
    }),
  ),
  truncated: z.boolean(),
})

export type PreviewResult = z.infer<typeof connectorPreviewResultSchema>

export interface ImportLimits {
  previewRows: number

  importRows: number

  maxObjectBytes: number
}

/**
 * The most rows one connector import commits. An import is one transaction and
 * its change events are written together at the end, holding the workspace's
 * change-sequence lock only then (see docs/subsystems/performance.md). Measured:
 * another write waits about 1 second at 3,000 rows and about 3 seconds at 5,000,
 * so the limit is 3,000. A bigger source is refused with a plain message, never
 * cut short.
 */
export const MAX_CONNECTOR_IMPORT_ROWS = IMPORT_ROW_LIMIT

/** What a connector imports when its config sets no `import_rows`. */
export const DEFAULT_CONNECTOR_IMPORT_ROWS = IMPORT_ROW_LIMIT

export const DEFAULT_IMPORT_LIMITS: ImportLimits = {
  previewRows: 100,

  importRows: DEFAULT_CONNECTOR_IMPORT_ROWS,
  maxObjectBytes: 100 * 1024 * 1024,
}

export function importLimitsFromConfig(
  config: ConnectorWire['config'],
): ImportLimits {
  const readPositive = (key: string, fallback: number): number => {
    const value = Number(config[key])

    return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
  }

  return {
    previewRows: readPositive(
      'preview_rows',
      DEFAULT_IMPORT_LIMITS.previewRows,
    ),
    importRows: Math.min(
      readPositive('import_rows', DEFAULT_IMPORT_LIMITS.importRows),
      MAX_CONNECTOR_IMPORT_ROWS,
    ),
    maxObjectBytes: readPositive(
      'max_object_bytes',
      DEFAULT_IMPORT_LIMITS.maxObjectBytes,
    ),
  }
}
