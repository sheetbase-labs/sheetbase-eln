import { t } from '#/copy'
import { z } from 'zod'

import type { RecordFormulaField } from '#/lib/record-formula'
import type { RecordModelVersionDefinition } from '#/lib/record-model-versions'

export type ModelVersionField = RecordModelVersionDefinition['fields'][number]

/** A version's field as a formula sees it. */
export function recordFormulaFieldOf(
  field: ModelVersionField,
): RecordFormulaField {
  return {
    id: field.id,
    name: field.field_name,
    label: field.label || field.field_name,
    logicalType: field.logical_type,
    nullable: field.nullable,
    quantity: field.quantity ?? null,
    unit: field.unit ?? null,
    validation: field.validation,
    cardinality: field.cardinality,
  }
}

export const UNSECTIONED = 'Fields'

export function fieldSection(field: ModelVersionField): string {
  return field.section || UNSECTIONED
}

export function fieldSource(field: ModelVersionField): string {
  return field.source || 'By hand'
}

export function fieldRequiredFor(field: ModelVersionField): 'release' | null {
  return field.required_for === 'release' ? 'release' : null
}

export function fieldTypeLabel(field: ModelVersionField): string {
  const live = (field.options ?? []).filter((o) => o.lifecycle !== 'retired')

  switch (field.logical_type) {
    case 'integer':
    case 'decimal': {
      const places =
        field.decimal_places ?? (field.logical_type === 'decimal' ? 1 : 0)

      return `Number, ${places} dp`
    }

    case 'category':
      return `Choice · ${live.length} option${live.length === 1 ? '' : 's'}`
    case 'boolean':
      return 'Yes or no'
    case 'date':
      return 'Date'
    case 'timestamp':
      return 'Date and time'
    case 'time':
      return 'Time'
    case 'duration':
      return 'Duration'
    case 'well':
      return 'Well position'
    case 'person':
      return 'Person'
    case 'reference':
      return 'Link'
    default:
      return 'Text'
  }
}

export function fieldUnit(field: ModelVersionField): string | null {
  const unit = z.string().safeParse(field.unit).data

  if (unit) return unit
  const stored = field.quantity?.storageUnit

  return stored || null
}

export function fieldRule(field: ModelVersionField): string | null {
  const lo = field.validation.min ?? null
  const hi = field.validation.max ?? null

  if (lo !== null && hi !== null) return `${lo}–${hi}`

  if (hi !== null) return `≤ ${hi}`

  if (lo !== null) return `≥ ${lo}`

  return null
}

export function fieldRequiredLabel(field: ModelVersionField): string {
  if (fieldRequiredFor(field)) return 'To release'

  return field.nullable ? 'No' : 'Yes'
}

export function groupFieldsBySection(
  fields: ModelVersionField[],
): { name: string; fields: ModelVersionField[] }[] {
  const groups: { name: string; fields: ModelVersionField[] }[] = []

  for (const field of [...fields].sort(
    (a, b) => a.display_order - b.display_order,
  )) {
    const name = fieldSection(field)
    const group = groups.find((g) => g.name === name)

    if (group) group.fields.push(field)
    else groups.push({ name, fields: [field] })
  }

  return groups
}

export interface FieldChange {
  id: string
  kind: 'Added' | 'Removed' | 'Changed'

  subject: string

  detail: string | null

  from?: string
  to?: string
}

export function diffModelVersions(
  before: RecordModelVersionDefinition | null,
  after: RecordModelVersionDefinition,
): FieldChange[] {
  const changes: FieldChange[] = []
  const prior = new Map((before?.fields ?? []).map((f) => [f.id, f]))
  const next = new Map(after.fields.map((f) => [f.id, f]))

  for (const field of after.fields) {
    const old = prior.get(field.id)

    if (field.lifecycle === 'retired') {
      if (old && old.lifecycle !== 'retired')
        changes.push({
          id: `field:${field.id}:removed`,
          kind: 'Removed',
          subject: field.label,
          detail: fieldTypeLabel(field),
        })
      continue
    }

    if (!old) {
      changes.push({
        id: `field:${field.id}:added`,
        kind: 'Added',
        subject: field.label,
        detail: [fieldTypeLabel(field), fieldSection(field)]
          .filter((part) => part !== UNSECTIONED)
          .join(' · '),
      })
      continue
    }

    if (old.label !== field.label)
      changes.push({
        id: `field:${field.id}:name`,
        kind: 'Changed',
        subject: field.label,
        detail: 'Name',
        from: old.label,
        to: field.label,
      })

    if (old.logical_type !== field.logical_type)
      changes.push({
        id: `field:${field.id}:type`,
        kind: 'Changed',
        subject: field.label,
        detail: 'Type',
        from: fieldTypeLabel(old).split(' · ')[0],
        to: fieldTypeLabel(field).split(' · ')[0],
      })

    if (fieldUnit(old) !== fieldUnit(field))
      changes.push({
        id: `field:${field.id}:unit`,
        kind: 'Changed',
        subject: field.label,
        detail: 'Unit',
        from: fieldUnit(old) ?? '—',
        to: fieldUnit(field) ?? '—',
      })

    if (fieldRule(old) !== fieldRule(field))
      changes.push({
        id: `field:${field.id}:rule`,
        kind: 'Changed',
        subject: field.label,
        detail: 'Rule',
        from: fieldRule(old) ?? 'none',
        to: fieldRule(field) ?? 'none',
      })

    if (fieldRequiredLabel(old) !== fieldRequiredLabel(field))
      changes.push({
        id: `field:${field.id}:required`,
        kind: 'Changed',
        subject: field.label,
        detail: 'Required',
        from: fieldRequiredLabel(old),
        to: fieldRequiredLabel(field),
      })

    if (Boolean(old.show_in_header) !== Boolean(field.show_in_header))
      changes.push({
        id: `field:${field.id}:header`,
        kind: 'Changed',
        subject: field.label,
        detail: 'In header',
        from: old.show_in_header ? 'Yes' : 'No',
        to: field.show_in_header ? 'Yes' : 'No',
      })
    const oldOptions = new Map((old.options ?? []).map((o) => [o.id, o]))
    const newOptions = new Map((field.options ?? []).map((o) => [o.id, o]))

    for (const [id, option] of oldOptions)
      if (!newOptions.has(id))
        changes.push({
          id: `field:${field.id}:option:${id}:removed`,
          kind: 'Removed',
          subject: `${option.label} option`,
          detail: field.label,
        })

    for (const [id, option] of newOptions)
      if (!oldOptions.has(id) && oldOptions.size > 0)
        changes.push({
          id: `field:${field.id}:option:${id}:added`,
          kind: 'Added',
          subject: `${option.label} option`,
          detail: field.label,
        })
  }

  for (const [id, field] of prior)
    if (!next.has(id))
      changes.push({
        id: `field:${id}:removed`,
        kind: 'Removed',
        subject: field.label,
        detail: fieldTypeLabel(field),
      })

  return changes
}

export function summariseChanges(
  changes: FieldChange[],
  isFirst: boolean,
  fieldCount: number,
): string {
  if (isFirst) return `Created with ${fieldCount} fields`

  if (!changes.length) return 'No field changes'

  return changes
    .map((c) =>
      c.kind === 'Changed' && c.detail
        ? `Changed ${c.subject} ${c.detail.toLowerCase()}`
        : `${c.kind} ${c.subject}`,
    )
    .join('; ')
}

/**
 * The reason stored on a draft that nobody has explained yet. People say what
 * changed when they submit the draft for approval, not before they start it.
 */
export function startedDraftReason(version: number): string {
  return t('library.models.recordModelVersions.draftV', { version })
}
