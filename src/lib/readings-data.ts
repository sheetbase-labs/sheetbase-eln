import { z } from 'zod'

import type { DataClient } from './data-client'
import { commitDatasetRowBatch } from './dataset-product'
import type { DatasetCommitResult, DatasetCommitRow } from './dataset-product'
import { AttachFileError, validateFileForUpload } from './file-attach'
import { FIELD_LOGICAL_TYPES } from './field-definition'
import { modelFieldValidationSchema, modelMetadataSchema } from './model-fields'

export type ReadingFieldType = ReadingFieldWire['logical_type']

const readingFieldSchema = z.object({
  field_id: z.string(),
  key: z.string(),
  label: z.string(),
  logical_type: z.enum(FIELD_LOGICAL_TYPES),
  nullable: z.boolean(),
  display_order: z.number(),
  quantity: modelMetadataSchema({
    symbol: z.string().optional(),
    storageUnit: z.string().optional(),
  }).nullable(),
  validation: modelFieldValidationSchema.nullable(),
  relationship: modelMetadataSchema({
    target: modelMetadataSchema({ modelKey: z.string().optional() }).optional(),
  }).nullable(),
})

export type ReadingFieldWire = z.infer<typeof readingFieldSchema>

export interface ReadingSampleWire {
  id: string
  identifier: string
  title: string

  project_id: string | null
}

export interface ReadingDatasetWire {
  id: string
  display_id: string | null
  name: string
  schema_version_id: string
  revision: number | string
}

export interface ReadingPlannedRowWire {
  id: string
  dataset_id: string
  planned_key: string | null
  scheduled_at: string | null
  sample_id: string | null
  measurement_field_id: string | null
}

export const readingQueryKeys = {
  samples: ['readings', 'samples'] as const,
  datasets: ['readings', 'datasets'] as const,
  plannedRows: ['readings', 'planned-rows'] as const,
  fields: (schemaVersionId: string) =>
    ['readings', 'fields', schemaVersionId] as const,
}

export async function listReadingSamples(
  client: DataClient,
  sampleId?: string,
): Promise<ReadingSampleWire[]> {
  return client.list<ReadingSampleWire>(
    'records',
    `?kind=eq.sample&deleted_at=is.null&archived_at=is.null&order=identifier.asc&select=id,identifier,title,project_id&limit=200${sampleId ? `&id=eq.${encodeURIComponent(sampleId)}` : ''}`,
  )
}

export async function listReadingDatasets(
  client: DataClient,
  datasetId?: string,
): Promise<ReadingDatasetWire[]> {
  return client.list<ReadingDatasetWire>(
    'datasets',
    `?lifecycle=eq.active&order=name.asc&select=id,display_id,name,schema_version_id,revision&limit=200${datasetId ? `&id=eq.${encodeURIComponent(datasetId)}` : ''}`,
  )
}

export async function listReadingFields(
  client: DataClient,
  schemaVersionId: string,
): Promise<ReadingFieldWire[]> {
  const fields = await client.list(
    'dataset_schema_version_fields',
    `?schema_version_id=eq.${encodeURIComponent(
      schemaVersionId,
    )}&lifecycle=eq.active&order=display_order.asc&select=field_id,key,label,logical_type,nullable,display_order,quantity,validation,relationship`,
  )

  return z.array(readingFieldSchema).parse(fields)
}

export async function listReadingPlannedRows(
  client: DataClient,
  datasetId?: string,
  plannedKey?: string,
): Promise<ReadingPlannedRowWire[]> {
  return client.list<ReadingPlannedRowWire>(
    'reading_planned_rows',
    `?order=planned_key.asc&select=id,dataset_id,planned_key,scheduled_at,sample_id,measurement_field_id${datasetId ? `&dataset_id=eq.${encodeURIComponent(datasetId)}` : ''}${plannedKey ? `&planned_key=eq.${encodeURIComponent(plannedKey)}` : ''}`,
  )
}

function isNumericType(type: ReadingFieldType): boolean {
  return type === 'integer' || type === 'decimal'
}

function targetModelKey(field: ReadingFieldWire): string | null {
  const modelKey = field.relationship?.target?.modelKey

  if (modelKey) return modelKey

  return field.validation?.targetModelKey || null
}

export function sampleBindingField(
  fields: readonly ReadingFieldWire[],
): ReadingFieldWire | null {
  return (
    fields.find(
      (field) =>
        field.logical_type === 'reference' &&
        targetModelKey(field) === 'sample',
    ) ?? null
  )
}

export function dilutionReadingField(
  fields: readonly ReadingFieldWire[],
): ReadingFieldWire | null {
  return (
    fields.find(
      (field) =>
        isNumericType(field.logical_type) &&
        (/dilution/i.test(field.key) || /dilution/i.test(field.label)),
    ) ?? null
  )
}

export function numericReadingFields(
  fields: readonly ReadingFieldWire[],
): ReadingFieldWire[] {
  return fields.filter((field) => isNumericType(field.logical_type))
}

function quantityUnit(field: ReadingFieldWire): string | null {
  const unit = field.quantity?.symbol ?? field.quantity?.storageUnit

  return unit || null
}

export function readingFieldUnit(field: ReadingFieldWire): string | null {
  return quantityUnit(field)
}

export interface OutOfRangeRule {
  min?: number
  max?: number
}

const outOfRangeMetadataSchema = z.object({
  systemFlags: z.object({
    out_of_range: z.object({
      min: z.number().optional().catch(undefined),
      max: z.number().optional().catch(undefined),
    }),
  }),
})

export function outOfRangeRule(field: ReadingFieldWire): OutOfRangeRule | null {
  const parsed = outOfRangeMetadataSchema.safeParse(
    field.validation?.extensions,
  )

  if (!parsed.success) return null
  const { min, max } = parsed.data.systemFlags.out_of_range

  if (min === undefined && max === undefined) return null

  return { min, max }
}

export function isReadingOutOfRange(
  field: ReadingFieldWire,
  value: number,
): boolean {
  const rule = outOfRangeRule(field)

  if (!rule || !Number.isFinite(value)) return false

  if (rule.min !== undefined && value < rule.min) return true

  if (rule.max !== undefined && value > rule.max) return true

  return false
}

export function reportedConcentration(
  rawValue: number,
  dilutionFactor: number | null | undefined,
): number | null {
  if (!Number.isFinite(rawValue)) return null

  if (dilutionFactor == null || !Number.isFinite(dilutionFactor))
    return rawValue

  return rawValue * dilutionFactor
}

export interface BuildReadingValuesInput {
  fields: readonly ReadingFieldWire[]
  measurementFieldId: string
  measurementValue: number
  sample: Pick<ReadingSampleWire, 'id' | 'identifier'>
  dilutionFieldId?: string | null
  dilutionFactor?: number | null
  noteFieldId?: string | null
  note?: string | null
}

export function buildReadingValues(input: BuildReadingValuesInput) {
  const measurement = input.fields.find(
    (field) => field.field_id === input.measurementFieldId,
  )

  if (!measurement || !isNumericType(measurement.logical_type)) {
    throw new Error('Choose a numeric measurement field for this dataset.')
  }

  if (!Number.isFinite(input.measurementValue)) {
    throw new Error('Enter a numeric value.')
  }

  const values = new Map<string, string | number>([
    [measurement.field_id, input.measurementValue],
  ])

  const binding = sampleBindingField(input.fields)

  if (binding) values.set(binding.field_id, input.sample.id)

  if (input.dilutionFieldId && input.dilutionFactor != null) {
    if (input.dilutionFieldId === measurement.field_id) {
      throw new Error('The measurement and dilution must be different fields.')
    }

    const dilution = input.fields.find(
      (field) => field.field_id === input.dilutionFieldId,
    )

    if (!dilution || !isNumericType(dilution.logical_type)) {
      throw new Error('Choose a numeric dilution field for this dataset.')
    }

    if (!Number.isFinite(input.dilutionFactor) || input.dilutionFactor <= 0) {
      throw new Error('Dilution factor must be greater than zero.')
    }

    if (
      dilution.logical_type === 'integer' &&
      !Number.isInteger(input.dilutionFactor)
    ) {
      throw new Error('This dataset stores dilution as a whole number.')
    }

    values.set(dilution.field_id, input.dilutionFactor)
  }

  const note = input.note?.trim()

  if (input.noteFieldId && note) {
    values.set(input.noteFieldId, note)
  }

  return Object.fromEntries(values)
}

export interface BuildReadingRowInput extends BuildReadingValuesInput {
  plannedKey: string

  rowId?: string
}

export function buildReadingRow(input: BuildReadingRowInput): DatasetCommitRow {
  const plannedKey = input.plannedKey.trim()

  if (plannedKey.length < 1 || plannedKey.length > 200) {
    throw new Error('This planned row has no usable key.')
  }

  return {
    operation: 'create',
    rowId: input.rowId ?? crypto.randomUUID(),
    plannedKey,
    values: buildReadingValues(input),
  }
}

export interface SubmitBenchReadingInput extends BuildReadingRowInput {
  datasetId: string

  expectedRevision: number

  idempotencyKey: string
}

export async function submitBenchReading(
  client: DataClient,
  input: SubmitBenchReadingInput,
): Promise<DatasetCommitResult> {
  return commitDatasetRowBatch(client, {
    datasetId: input.datasetId,
    expectedRevision: input.expectedRevision,
    idempotencyKey: input.idempotencyKey,
    rows: [buildReadingRow(input)],
  })
}

const READING_ERROR_MESSAGES = new Map(
  Object.entries({
    stale_dataset_revision: 'The dataset changed. Reload and try again.',
    dataset_archived: 'This dataset is archived and cannot receive readings.',
    row_id_exists: 'That reading already exists.',
    unknown_field: 'A field is no longer part of the dataset schema.',
    invalid_field_id: 'The dataset field is invalid.',
    required_value: 'A required value is missing.',
    numeric_validation: 'The value is outside the field’s allowed range.',
    text_validation: 'The text does not match the field’s rules.',
    invalid_value_type: 'The value type does not match the field.',
    invalid_reference: 'The linked record was not found in this workspace.',
    invalid_person: 'Choose someone in this workspace.',
    wrong_unit: 'That unit measures something else. Use the field’s unit.',
    invalid_category_option: 'The category option is invalid.',
    invalid_cardinality: 'The number of values is wrong for this field.',
  }),
)

export function readingCommitErrorMessage(
  result: DatasetCommitResult,
  fields: readonly ReadingFieldWire[] = [],
): string | null {
  if (result.ok) return null
  const byId = new Map(fields.map((field) => [field.field_id, field]))

  const messages = (result.errors ?? []).map((error) => {
    const base =
      READING_ERROR_MESSAGES.get(error.code) ?? `Couldn’t save (${error.code}).`

    const field = error.fieldId ? byId.get(error.fieldId) : undefined

    return field ? `${field.label}: ${base}` : base
  })

  return messages.length > 0
    ? Array.from(new Set(messages)).join(' ')
    : 'The reading did not pass validation.'
}

export interface AttachPhotoInput {
  sampleRecordId: string

  projectId: string
  file: File
}

export interface AttachedPhoto {
  fileRecordId: string
  fileIdentifier: string
  displayName: string
  mediaType: string
  byteSize: number
}

export async function attachPhotoToSample(
  client: DataClient,
  input: AttachPhotoInput,
): Promise<AttachedPhoto> {
  const checked = validateFileForUpload(input.file)

  if (!checked.ok) throw new AttachFileError(checked.message, checked.code)
  const mediaType = checked.mediaType

  const authorizeRes = await fetch('/api/files/upload-authorize', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      projectId: input.projectId,
      displayName: input.file.name,
      mediaType,
      byteSize: input.file.size,
    }),
  })

  if (authorizeRes.status >= 400) {
    throw new AttachFileError(
      `Upload was refused (${authorizeRes.status}).`,
      authorizeRes.status === 401 || authorizeRes.status === 403
        ? 'permission_denied'
        : 'server_error',
    )
  }

  const meta = z
    .object({ fileRecordId: z.string(), fileIdentifier: z.string() })
    .parse(await authorizeRes.json())

  const uploadRes = await fetch(`/api/files/${meta.fileRecordId}/upload`, {
    method: 'PUT',
    headers: { 'content-type': mediaType },
    body: input.file,
  })

  if (uploadRes.status >= 400) {
    throw new AttachFileError(
      `Upload failed (${uploadRes.status}).`,
      'server_error',
    )
  }

  await client.rpc('create_record_link', {
    p_source_record_id: input.sampleRecordId,
    p_target_kind: 'file',
    p_target_identifier: meta.fileIdentifier,
    p_link_type: 'file',
    p_target_record_id: meta.fileRecordId,
    p_label: null,
  })

  return {
    fileRecordId: meta.fileRecordId,
    fileIdentifier: meta.fileIdentifier,
    displayName: input.file.name,
    mediaType,
    byteSize: input.file.size,
  }
}
