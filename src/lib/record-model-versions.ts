import { z } from 'zod'

import { FIELD_LOGICAL_TYPES } from './field-definition'
import type { DataClient } from './data-client'
import {
  modelFieldUnitSchema,
  modelFieldValidationSchema,
  modelMetadataSchema,
} from './model-fields'
import { pipelineJsonValueSchema } from './pipelines/types'
import { datasetFieldRelationshipSchema } from './dataset-schema-definition-rpc'

export const RECORD_MODEL_VERSION_KIND = 'record_model_version'

export type ModelChangeScope =
  'new-records-only' | 'also-migrate-open-experiments'

export const MODEL_CHANGE_SCOPES: readonly ModelChangeScope[] = [
  'new-records-only',
  'also-migrate-open-experiments',
]

const optionFields = {
  id: z.uuid(),
  key: z.string(),
  label: z.string(),
  lifecycle: z.enum(['active', 'retired']),
}

const optionSchema = modelMetadataSchema({
  ...optionFields,
  displayOrder: z.number().int(),
})

const storedOptionSchema = modelMetadataSchema({
  ...optionFields,
  display_order: z.number().int(),
}).transform(({ display_order: displayOrder, ...rest }) => ({
  ...rest,
  displayOrder,
}))

const fieldSchema = modelMetadataSchema({
  id: z.uuid(),
  field_name: z.string().min(1),
  label: z.string().min(1),
  description: z.string().nullable().optional(),
  logical_type: z.enum(FIELD_LOGICAL_TYPES),
  nullable: z.boolean(),
  display_order: z.number().int(),
  lifecycle: z.enum(['active', 'retired']),
  default_value: pipelineJsonValueSchema.optional(),
  validation: modelFieldValidationSchema,
  cardinality: z.enum(['one', 'many']),
  relationship: datasetFieldRelationshipSchema.nullable().optional(),
  category_source: modelMetadataSchema({
    kind: z.enum(['embedded', 'vocabulary']),
    vocabularyId: z.string().optional(),
  })
    .nullable()
    .optional(),
  section: z.string().nullable().optional(),

  show_in_header: z.boolean().optional(),
  source: z.string().nullable().optional(),
  required_for: z.enum(['release']).nullable().optional(),
  decimal_places: z.number().int().nonnegative().optional(),
  unit: z.union([z.string(), modelFieldUnitSchema]).nullable().optional(),
  quantity: modelMetadataSchema({
    kind: z.string(),
    dimension: z.string(),
    storageUnit: z.string(),
    allowedInputUnits: z.array(z.string()).optional(),
    preferredDisplayUnit: z.string().optional(),
  })
    .nullable()
    .optional(),
  options: z.array(z.union([optionSchema, storedOptionSchema])).optional(),
})

export const recordModelVersionSchema = modelMetadataSchema({
  id: z.uuid(),
  model_id: z.uuid(),
  workspace_id: z.uuid(),
  version: z.number().int().positive(),
  revision: z.number().int().positive(),
  lifecycle: z.enum(['draft', 'published']),
  definition: modelMetadataSchema({ fields: z.array(fieldSchema) }),
  reason: z.string(),
  created_at: z.string(),
  updated_at: z.string().optional(),
  created_by_user_id: z.string().nullable(),
  published_at: z.string().nullable(),
})

export type RecordModelVersion = z.infer<typeof recordModelVersionSchema>

export type RecordModelVersionDefinition = RecordModelVersion['definition']

const usageSchema = z.object({
  version_id: z.uuid(),
  record_count: z.number().int().nonnegative(),
  created_record_count: z.number().int().nonnegative(),
  upgraded_record_count: z.number().int().nonnegative(),
  migratable_record_count: z.number().int().nonnegative(),
})

export async function listRecordModelVersionUsage(
  client: DataClient,
  modelId: string,
) {
  return z.array(usageSchema).parse(
    await client.rpc('record_model_version_usage', {
      p_model_id: modelId,
    }),
  )
}

export async function listRecordModelVersions(
  client: DataClient,
  modelId: string,
) {
  const rows = await client.list<unknown>(
    'record_model_versions',
    `?model_id=eq.${encodeURIComponent(modelId)}&order=version.desc`,
  )

  return z.array(recordModelVersionSchema).parse(rows)
}

export async function createRecordModelVersion(
  client: DataClient,
  input: { modelId: string; reason: string },
) {
  return recordModelVersionSchema.parse(
    await client.rpc('create_record_model_version', {
      p_model_id: input.modelId,
      p_reason: input.reason,
    }),
  )
}

export async function replaceRecordModelVersionDefinition(
  client: DataClient,
  input: {
    versionId: string
    expectedRevision: number
    definition: RecordModelVersionDefinition
    reason: string
    migrationScope?: ModelChangeScope
  },
) {
  const version = recordModelVersionSchema.parse(
    await client.rpc('replace_record_model_version_definition', {
      p_version_id: input.versionId,
      p_expected_revision: input.expectedRevision,

      p_definition: input.migrationScope
        ? { ...input.definition, migrationScope: input.migrationScope }
        : input.definition,
      p_reason: input.reason,
    }),
  )

  return version
}

export interface ModelMigrationResult {
  migrated: number
  recordIds: string[]
}

export async function migrateOpenExperimentsToModelVersion(
  client: DataClient,
  input: { modelId: string; versionId: string; reason: string },
): Promise<ModelMigrationResult> {
  const result = await client.rpc<{ migrated: number; recordIds: string[] }>(
    'migrate_open_experiments_to_model_version',
    {
      p_model_id: input.modelId,
      p_version_id: input.versionId,
      p_reason: input.reason,
    },
  )

  return { migrated: result.migrated, recordIds: result.recordIds }
}

export async function discardRecordModelVersion(
  client: DataClient,
  versionId: string,
) {
  await client.rpc('discard_record_model_version', {
    p_version_id: versionId,
  })
}

export async function publishRecordModelVersion(
  client: DataClient,
  versionId: string,
) {
  await client.rpc('publish_record_model_version', { p_version_id: versionId })
}

export async function upgradeRecordModelRecord(
  client: DataClient,
  input: {
    recordId: string
    versionId: string
    expectedMetadataVersion: number
    reason: string
  },
) {
  await client.rpc('upgrade_record_model_record', {
    p_record_id: input.recordId,
    p_version_id: input.versionId,
    p_expected_metadata_version: input.expectedMetadataVersion,
    p_reason: input.reason,
  })
}
