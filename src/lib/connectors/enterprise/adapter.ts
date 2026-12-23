import { z } from 'zod'
import type { DataClient } from '#/lib/data-client'
import type { ConnectorWire } from '../types'
import type {
  ImportLimits,
  PostgresConnectorConfig,
  S3ConnectorConfig,
  TrinoConnectorConfig,
  PostgresDiscoveryResult,
  S3DiscoveryPage,
  PreviewResult,
  TestConnectionResult,
} from './types'
import type {
  ImportColumnMapping,
  ImportTargetField,
} from '#/lib/import-mapping'

export interface ConnectorAdapterContext {
  client: DataClient
  workspaceId: string
  connector: ConnectorWire
  limits: ImportLimits

  secrets: Record<string, string>

  token: string

  readFileObject: (
    workspaceId: string,
    recordId: string,
  ) => Promise<{
    id: string
    storage_key: string
    status: string
    version: number
  } | null>
}

export interface ConnectorImportTarget {
  datasetId?: string | null
  expectedRevision?: number | null
  newDatasetName?: string | null
  schemaVersionId: string
  fields: ImportTargetField[]
}

const importTargetFieldSchema = z.object({
  id: z.string(),
  key: z.string().optional(),
  label: z.string(),
  logicalType: z.string(),
  nullable: z.boolean(),
  options: z
    .array(
      z.object({
        id: z.string(),
        key: z.string().optional(),
        label: z.string(),
      }),
    )
    .optional(),
  unit: z.string().nullish(),
  kind: z.enum([
    'dataset-field',
    'record-field',
    'record-title',
    'record-status',
  ]),
}) satisfies z.ZodType<ImportTargetField>

export const connectorImportTargetSchema = z.object({
  datasetId: z.string().nullish(),
  expectedRevision: z.number().nullish(),
  newDatasetName: z.string().nullish(),
  schemaVersionId: z.string(),
  fields: z.array(importTargetFieldSchema),
}) satisfies z.ZodType<ConnectorImportTarget>

export const connectorImportMappingsSchema = z.array(
  z.discriminatedUnion('kind', [
    z.object({ source: z.string(), kind: z.literal('ignore') }),
    z.object({
      source: z.string(),
      kind: z.literal('field'),
      field: importTargetFieldSchema,
      sourceUnit: z.string().nullish(),
    }),
  ]),
) satisfies z.ZodType<ImportColumnMapping[]>

export interface ConnectorImportRequest<TSource> {
  source: TSource

  projectId?: string | null
  target: ConnectorImportTarget
  mappings?: ImportColumnMapping[]
}

export const connectorImportResultSchema = z.object({
  runId: z.string(),
  attempt: z.number(),
  alreadyCompleted: z.boolean(),
  rowCount: z.number(),
  datasetId: z.string(),
  datasetRevision: z.number().optional(),
})

export type ConnectorImportResult = z.infer<typeof connectorImportResultSchema>

export interface EnterpriseConnectorAdapter<
  TSource =
    | S3ConnectorConfig
    | PostgresConnectorConfig
    | TrinoConnectorConfig,
> {
  readonly id: string

  readonly requiredSecrets: readonly string[]
  readonly optionalSecrets?: readonly string[]

  parseConfig: (config: ConnectorWire['config']) => TSource
  testConnection: (
    context: ConnectorAdapterContext,
    source: TSource,
  ) => Promise<Pick<TestConnectionResult, 'detail'>>
  discover: (
    context: ConnectorAdapterContext,
    source: TSource,
    query: ConnectorWire['config'],
  ) => Promise<S3DiscoveryPage | PostgresDiscoveryResult>
  preview: (
    context: ConnectorAdapterContext,
    source: TSource,
    selector: ConnectorWire['config'],
  ) => Promise<PreviewResult>
  ingest: (
    context: ConnectorAdapterContext,
    source: TSource,
    request: ConnectorImportRequest<ConnectorWire['config']>,
  ) => Promise<ConnectorImportResult>
}

export interface AnyEnterpriseConnectorAdapter {
  id: string
  requiredSecrets: readonly string[]
  optionalSecrets?: readonly string[]
  parseConfig: (
    config: ConnectorWire['config'],
  ) => S3ConnectorConfig | PostgresConnectorConfig | TrinoConnectorConfig
  testConnection: (
    context: ConnectorAdapterContext,
    source: never,
  ) => Promise<Pick<TestConnectionResult, 'detail'>>
  discover: (
    context: ConnectorAdapterContext,
    source: never,
    query: ConnectorWire['config'],
  ) => Promise<S3DiscoveryPage | PostgresDiscoveryResult>
  preview: (
    context: ConnectorAdapterContext,
    source: never,
    selector: ConnectorWire['config'],
  ) => Promise<PreviewResult>
  ingest: (
    context: ConnectorAdapterContext,
    source: never,
    request: ConnectorImportRequest<ConnectorWire['config']>,
  ) => Promise<ConnectorImportResult>
}
