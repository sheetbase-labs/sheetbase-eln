import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'
import type { NotebookRecord, RecordWire } from '#/lib/notebook-data'
import { toRecord } from '#/lib/notebook-data'

export type ScientificRecordKind = 'sample' | 'material' | 'protocol_template'

export const SCIENTIFIC_RECORD_KINDS: readonly ScientificRecordKind[] = [
  'sample',
  'material',
  'protocol_template',
]

export function isScientificRecordKind(
  kind: string,
): kind is ScientificRecordKind {
  return (
    kind === 'sample' || kind === 'material' || kind === 'protocol_template'
  )
}

export const KIND_PREFIX: Record<ScientificRecordKind, string> = {
  sample: 'SMP',
  material: 'MAT',
  protocol_template: 'PRT',
}

export function identifierPattern(kind: ScientificRecordKind): RegExp {
  const prefix = KIND_PREFIX[kind]

  return new RegExp(`^${prefix}-\\d{3,}$`)
}

export interface RecordFieldDefinitionWire {
  id: string
  workspace_id: string
  kind: string
  field_name: string
  label: string
  description: string | null
  display_order: number
  logical_type: string
  nullable: boolean
  default_value: unknown
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- The unit JSONB is written by the field-definition editor and read here only for its display `symbol`; the remaining keys belong to the field's dimension.
  unit: Record<string, unknown> | null
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- The validation JSONB holds whichever rules the field's logical type declares; this module reads only `enum`.
  validation: Record<string, unknown>
  lifecycle: string
  created_at: string
  updated_at: string
}

export interface RecordFieldDefinition {
  id: string
  workspaceId: string
  kind: ScientificRecordKind
  fieldName: string
  label: string
  description: string | null
  displayOrder: number
  logicalType: PropertyLogicalType
  nullable: boolean
  defaultValue: unknown
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- The unit JSONB is written by the field-definition editor and read here only for its display `symbol`; the remaining keys belong to the field's dimension.
  unit: Record<string, unknown> | null
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- The validation JSONB holds whichever rules the field's logical type declares; this module reads only `enum`.
  validation: Record<string, unknown>
  lifecycle: 'active' | 'retired'
}

export type PropertyLogicalType =
  'text' | 'integer' | 'decimal' | 'boolean' | 'date' | 'timestamp' | 'category'

const LOGICAL_TYPES: readonly PropertyLogicalType[] = [
  'text',
  'integer',
  'decimal',
  'boolean',
  'date',
  'timestamp',
  'category',
]

export function isPropertyLogicalType(
  type: string,
): type is PropertyLogicalType {
  return LOGICAL_TYPES.some((logicalType) => logicalType === type)
}

export function toFieldDefinition(
  row: RecordFieldDefinitionWire,
): RecordFieldDefinition {
  if (!isScientificRecordKind(row.kind)) {
    throw new Error(`unexpected field-definition kind: ${row.kind}`)
  }

  if (!isPropertyLogicalType(row.logical_type)) {
    throw new Error(`unexpected logical_type: ${row.logical_type}`)
  }

  return {
    id: row.id,
    workspaceId: row.workspace_id,
    kind: row.kind,
    fieldName: row.field_name,
    label: row.label,
    description: row.description,
    displayOrder: row.display_order,
    logicalType: row.logical_type,
    nullable: row.nullable,
    defaultValue: row.default_value,
    unit: row.unit,
    validation: row.validation,
    lifecycle: row.lifecycle === 'retired' ? 'retired' : 'active',
  }
}

export interface PropertyValidationError {
  field: string
  message: string
}

export function validateProperties(
  kind: ScientificRecordKind,
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- A record's properties JSONB carries whatever each field definition declares; this kernel reads them by field name through the definitions.
  properties: Record<string, unknown>,
  definitions: RecordFieldDefinition[],
): PropertyValidationError[] {
  const errors: PropertyValidationError[] = []

  const active = definitions.filter(
    (d) => d.kind === kind && d.lifecycle === 'active',
  )

  for (const def of active) {
    const present = Object.hasOwn(properties, def.fieldName)
    const value = present ? properties[def.fieldName] : undefined

    if (!present || value === null || value === undefined) {
      if (
        !def.nullable &&
        (value === null || value === undefined || !present)
      ) {
        errors.push({
          field: def.fieldName,
          message: `${def.label} is required.`,
        })
      }

      continue
    }

    const typeError = checkLogicalType(def, value)

    if (typeError) errors.push({ field: def.fieldName, message: typeError })
  }

  return errors
}

const TEXT_VALUE = z.string()
const DECIMAL_VALUE = z.number()
const BOOLEAN_VALUE = z.boolean()
const DATE_VALUE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const TIMESTAMP_VALUE = z
  .string()
  .refine((candidate) => !Number.isNaN(Date.parse(candidate)))

function checkLogicalType(
  def: RecordFieldDefinition,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A property value is raw JSONB from the record; this function is the literal-type decoder the field definitions drive.
  value: unknown,
): string | null {
  switch (def.logicalType) {
    case 'text':
      return TEXT_VALUE.safeParse(value).success
        ? null
        : `${def.label} must be text.`
    case 'integer':
      return Number.isInteger(value)
        ? null
        : `${def.label} must be a whole number.`
    case 'decimal':
      return DECIMAL_VALUE.safeParse(value).success
        ? null
        : `${def.label} must be a number.`
    case 'boolean':
      return BOOLEAN_VALUE.safeParse(value).success
        ? null
        : `${def.label} must be true or false.`
    case 'category': {
      const decoded = TEXT_VALUE.safeParse(value)

      if (!decoded.success) return `${def.label} must be text.`

      const enumValues = Array.isArray(def.validation.enum)
        ? def.validation.enum
        : null

      if (
        enumValues &&
        enumValues.length > 0 &&
        !enumValues.includes(decoded.data)
      ) {
        return `${def.label} must be one of: ${enumValues.join(', ')}.`
      }

      return null
    }

    case 'date':
      return DATE_VALUE.safeParse(value).success
        ? null
        : `${def.label} must be a date (YYYY-MM-DD).`
    case 'timestamp':
      return TIMESTAMP_VALUE.safeParse(value).success
        ? null
        : `${def.label} must be a timestamp.`
    default:
      return null
  }
}

export type SampleStatus =
  'available' | 'reserved' | 'consumed' | 'expired' | 'quarantined' | 'frozen'

export type MaterialStatus =
  | 'available'
  | 'reserved'
  | 'consumed'
  | 'expired'
  | 'quarantined'
  | 'low_stock'

export type ProtocolStatus = 'draft' | 'active' | 'under_review'

export const KIND_STATUS_VOCABULARY: Record<
  ScientificRecordKind,
  readonly string[]
> = {
  sample: [
    'available',
    'reserved',
    'consumed',
    'expired',
    'quarantined',
    'frozen',
  ],
  material: [
    'available',
    'reserved',
    'consumed',
    'expired',
    'quarantined',
    'low_stock',
  ],
  protocol_template: ['draft', 'active', 'under_review'],
}

export function linkTypeForKind(kind: ScientificRecordKind): string {
  return kind === 'protocol_template' ? 'protocol' : kind
}

export const DUPLICATE_SCIENTIFIC_LINK_MESSAGE =
  'This record is already linked.'

const LINK_ERROR_FIELDS = z.looseObject({
  code: z.unknown().optional(),
  message: z.unknown().optional(),
  status: z.unknown().optional(),
})

function linkErrorFields(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A caught transport throw is untyped by definition; this is the decoder that lifts its code, status and message out.
  error: unknown,
) {
  if (error instanceof Error) {
    // SAFETY: the transport throws its own error class, which carries an

    const coded = error as Error & { code?: unknown; status?: unknown }

    return { code: coded.code, message: coded.message, status: coded.status }
  }

  return error
}

export function isDuplicateLinkError(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A caught throw is untyped by definition; this predicate decodes the code, status and message the transport reports.
  error: unknown,
): boolean {
  const decoded = LINK_ERROR_FIELDS.safeParse(linkErrorFields(error))

  if (!decoded.success) return false

  const code = TEXT_VALUE.safeParse(decoded.data.code).data ?? null
  const message = TEXT_VALUE.safeParse(decoded.data.message).data ?? ''
  const status = DECIMAL_VALUE.safeParse(decoded.data.status).data ?? null

  if (code === '23505' || code === 'conflict') return true

  if (
    status === 409 &&
    /duplicate|already exists|already linked/i.test(message)
  )
    return true

  return /duplicate key|already linked|already exists/i.test(message)
}

export function createScientificLink(
  client: DataClient,
  sourceRecordId: string,
  target: { id: string; kind: ScientificRecordKind; identifier: string },
): Promise<void> {
  return client.rpc<void>('create_record_link', {
    p_source_record_id: sourceRecordId,
    p_target_kind: target.kind,
    p_target_identifier: target.identifier,
    p_link_type: linkTypeForKind(target.kind),
    p_target_record_id: target.id,
  })
}

export function fetchFieldDefinitions(
  client: DataClient,
  kind: ScientificRecordKind,
): Promise<RecordFieldDefinition[]> {
  return client
    .list<RecordFieldDefinitionWire>(
      'record_field_definitions',
      `?kind=eq.${kind}&lifecycle=eq.active&order=display_order.asc`,
    )
    .then((rows) => rows.map(toFieldDefinition))
}

export function searchRecords(
  client: DataClient,
  kind: ScientificRecordKind,
  query: string,
  opts: { includeArchived?: boolean } = {},
): Promise<NotebookRecord[]> {
  const trimmed = query.trim()
  const filters: string[] = [`kind=eq.${kind}`, 'deleted_at=is.null']

  if (trimmed) {
    const enc = encodeURIComponent(`${trimmed}*`)
    filters.push(`(identifier=ilike.${enc},title=ilike.${enc})`)
  }

  filters.push('order=archived_at.asc,identifier.asc')

  if (!opts.includeArchived) {
    filters.splice(filters.length - 1, 0, 'archived_at=is.null')
  }

  return client
    .list<RecordWire>('records', `?${filters.join('&')}`)
    .then((rows) => rows.map(toRecord))
}

export function fetchRecordById(
  client: DataClient,
  recordId: string,
): Promise<NotebookRecord | null> {
  return client
    .list<RecordWire>('records', `?id=eq.${recordId}`)
    .then((rows) => (rows.length > 0 ? toRecord(rows[0]) : null))
}

export interface PropertySummaryEntry {
  fieldName: string
  label: string
  value: unknown
  logicalType: PropertyLogicalType
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- The unit JSONB is written by the field-definition editor and read here only for its display `symbol`; the remaining keys belong to the field's dimension.
  unit: Record<string, unknown> | null

  orphaned: boolean
}

export function summariseProperties(
  kind: ScientificRecordKind,
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- A record's properties JSONB carries whatever each field definition declares; this projection reads them by field name through the definitions.
  properties: Record<string, unknown>,
  definitions: RecordFieldDefinition[],
): PropertySummaryEntry[] {
  const defs = definitions
    .filter((d) => d.kind === kind)
    .sort((a, b) => a.displayOrder - b.displayOrder)

  const entries: PropertySummaryEntry[] = []
  const seen = new Set<string>()

  for (const def of defs) {
    if (!Object.hasOwn(properties, def.fieldName)) continue
    entries.push({
      fieldName: def.fieldName,
      label: def.label,
      value: properties[def.fieldName],
      logicalType: def.logicalType,
      unit: def.unit,
      orphaned: def.lifecycle === 'retired',
    })
    seen.add(def.fieldName)
  }

  for (const key of Object.keys(properties)) {
    if (seen.has(key)) continue
    entries.push({
      fieldName: key,
      label: key,
      value: properties[key],
      logicalType: 'text',
      unit: null,
      orphaned: true,
    })
  }

  return entries
}

export function formatPropertyValue(entry: PropertySummaryEntry): string {
  const { value, unit } = entry

  if (value === null || value === undefined || value === '') return '—'

  const unitSymbol = PROPERTY_UNIT.safeParse(unit).data?.symbol ?? null
  const formatted = formatPropertyScalar(value)

  return unitSymbol ? `${formatted} ${unitSymbol}` : formatted
}

const PROPERTY_UNIT = z.object({ symbol: z.string() })

function formatPropertyScalar(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A property value is raw JSONB from the record; this function renders whatever it holds.
  value: unknown,
): string {
  return String(value)
}

export const scientificRecordQueryKeys = {
  fieldDefinitions: (kind: ScientificRecordKind) => [
    'sci-001',
    'field-definitions',
    kind,
  ],
  search: (kind: ScientificRecordKind, query: string) => [
    'sci-001',
    'search',
    kind,
    query,
  ],
  record: (id: string) => ['sci-001', 'record', id],
}
