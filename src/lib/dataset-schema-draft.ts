import { DataClientError } from './data-client'
import { z } from 'zod'
import { FIELD_LOGICAL_TYPES } from './field-definition'
import type {
  CanonicalDatasetSchemaField,
  DatasetSchemaFieldInput,
} from './dataset-schema-definition-rpc'

export const DATASET_FIELD_TYPES = FIELD_LOGICAL_TYPES

export interface DraftField extends DatasetSchemaFieldInput {
  rowKey: string
}

export function toDraftField(field: CanonicalDatasetSchemaField): DraftField {
  return {
    rowKey: field.field_id,
    fieldId: field.field_id,
    key: field.key,
    label: field.label,
    description: field.description,
    logicalType: field.logical_type,
    nullable: field.nullable,
    defaultValue: field.default_value ?? null,
    relationship: field.relationship ?? null,
    quantity: field.quantity ?? null,
    validation: field.validation ?? {},
    category: field.category ?? null,
    cardinality: field.cardinality === 'many' ? 'many' : 'one',
    lifecycle: field.lifecycle === 'retired' ? 'retired' : 'active',
    displayOrder: field.display_order,
  }
}

export function newDraftField(displayOrder: number): DraftField {
  return {
    rowKey: `new-${crypto.randomUUID()}`,
    key: '',
    label: 'New field',
    logicalType: 'text',
    nullable: true,
    displayOrder,
  }
}

export function moveField(
  rows: readonly DraftField[],
  rowKey: string,
  delta: -1 | 1,
): DraftField[] {
  const from = rows.findIndex((row) => row.rowKey === rowKey)
  const to = from + delta

  if (from < 0 || to < 0 || to >= rows.length) return [...rows]
  const next = [...rows]
  next[from] = rows[to]
  next[to] = rows[from]

  return next
}

export function orderedForSave(
  rows: readonly DraftField[],
): DatasetSchemaFieldInput[] {
  return rows.map((row, index) => ({
    fieldId: row.fieldId,
    key: row.key.trim(),
    label: row.label.trim(),
    description: row.description ?? null,
    logicalType: row.logicalType,
    nullable: row.nullable ?? true,
    defaultValue: row.defaultValue ?? null,
    quantity: row.quantity ?? null,
    validation: row.validation ?? {},
    category: row.category ?? null,
    relationship: row.relationship ?? null,
    cardinality: row.cardinality ?? 'one',
    lifecycle: row.lifecycle ?? 'active',
    displayOrder: index + 1,
  }))
}

export interface ChangeSummary {
  total: number
  byKey: Map<string, 'Added' | 'Changed'>
  removed: CanonicalDatasetSchemaField[]
}

export function computeChanges(
  rows: readonly DatasetSchemaFieldInput[],
  published: readonly CanonicalDatasetSchemaField[],
): ChangeSummary {
  const byKey = new Map<string, 'Added' | 'Changed'>()
  const publishedByKey = new Map(published.map((f) => [f.key, f]))

  for (const row of rows) {
    const before = publishedByKey.get(row.key)

    if (!before) {
      byKey.set(row.key, 'Added')
    } else if (fieldContract(toDraftField(before)) !== fieldContract(row)) {
      byKey.set(row.key, 'Changed')
    }
  }

  const draftKeys = new Set(rows.map((r) => r.key))
  const removed = published.filter((f) => !draftKeys.has(f.key))

  return { total: byKey.size + removed.length, byKey, removed }
}

const KEY_PATTERN = /^[a-z][a-z0-9_]*$/

const relationshipSchema = z.object({
  target: z.object({
    kind: z.literal('model'),
    modelKey: z.string().trim().min(1),
  }),
  cardinality: z.enum(['one', 'many']),
})

export function validateDraft(
  rows: readonly DraftField[],
): Map<string, string> {
  const issues = new Map<string, string>()
  const firstByKey = new Map<string, string>()

  for (const row of rows) {
    const label = row.label.trim()
    const key = row.key.trim()

    if (!label) issues.set(row.rowKey, 'Name is required.')

    if (!key) {
      if (!issues.has(row.rowKey)) issues.set(row.rowKey, 'Key is required.')
    } else if (!KEY_PATTERN.test(key)) {
      issues.set(
        row.rowKey,
        'Use lower-case letters, numbers and _, starting with a letter.',
      )
    } else if (firstByKey.has(key)) {
      issues.set(
        row.rowKey,
        `Key ${key} is already used by ${firstByKey.get(key)}. Keys must be unique: records store values by key.`,
      )
    } else {
      firstByKey.set(key, label || key)
    }

    const validation = row.validation ?? {}
    const min = validation.min ?? null
    const max = validation.max ?? null

    if (min !== null && max !== null && min > max) {
      issues.set(row.rowKey, 'Minimum is more than maximum.')
    }

    const minLength = validation.minLength ?? null
    const maxLength = validation.maxLength ?? null

    if (minLength !== null && maxLength !== null && minLength > maxLength) {
      issues.set(row.rowKey, 'Minimum length is more than maximum length.')
    }

    const relationship = relationshipSchema.safeParse(row.relationship)

    if (row.logicalType === 'reference' && !relationship.success) {
      issues.set(
        row.rowKey,
        'A link column needs a record type. Choose it in Configuration.',
      )
    }

    if (
      row.logicalType === 'reference' &&
      relationship.success &&
      relationship.data.cardinality !== (row.cardinality ?? 'one')
    ) {
      issues.set(row.rowKey, 'Field and reference cardinality must agree.')
    }

    if (row.cardinality === 'many' && row.defaultValue != null) {
      issues.set(
        row.rowKey,
        'Many-valued fields cannot have a default. Clear the default first.',
      )
    }
  }

  return issues
}

export function stableJson(value: z.core.util.JSONType): string {
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Finite JSON is already validated; only objects need key sorting, while scalar JSON retains its native encoding.
  if (value === null || typeof value !== 'object') return JSON.stringify(value)

  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`

  const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b))

  return `{${entries
    .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
    .join(',')}}`
}

export function fieldContract(field: DatasetSchemaFieldInput): string {
  return stableJson([
    field.key,
    field.label,
    field.description ?? null,
    field.logicalType,
    field.nullable ?? true,
    field.defaultValue ?? null,
    field.quantity ?? null,
    field.validation ?? {},
    field.category ?? null,
    field.cardinality ?? 'one',
    field.lifecycle ?? 'active',
    field.relationship ?? null,
  ])
}

export function fieldSnapshot(
  rows: readonly DraftField[],
): Map<string, string> {
  return new Map(rows.map((row) => [row.rowKey, fieldContract(row)]))
}

export function changedKeys(
  base: ReadonlyMap<string, string>,
  next: ReadonlyMap<string, string>,
): Set<string> {
  const changed = new Set<string>()

  for (const [key, signature] of next) {
    if (base.get(key) !== signature) changed.add(key)
  }

  for (const key of base.keys()) {
    if (!next.has(key)) changed.add(key)
  }

  return changed
}

export interface DraftConflict {
  serverRows: DraftField[]

  serverRevision: number

  theirs: Set<string>

  mine: Set<string>

  overlap: boolean
}

export function detectDraftConflict(input: {
  base: ReadonlyMap<string, string>
  mine: readonly DraftField[]
  serverRows: readonly DraftField[]
  serverRevision: number
}): DraftConflict {
  const theirs = changedKeys(input.base, fieldSnapshot(input.serverRows))
  const mine = changedKeys(input.base, fieldSnapshot(input.mine))
  const overlap = [...mine].some((key) => theirs.has(key))

  return {
    serverRows: [...input.serverRows],
    serverRevision: input.serverRevision,
    theirs,
    mine,
    overlap,
  }
}

export function mergeDraftRows(input: {
  base: ReadonlyMap<string, string>
  mine: readonly DraftField[]
  theirs: ReadonlySet<string>
  serverRows: readonly DraftField[]
}): DraftField[] {
  const mineChanged = changedKeys(input.base, fieldSnapshot(input.mine))
  const myByKey = new Map(input.mine.map((row) => [row.rowKey, row]))
  const myKeys = new Set(input.mine.map((row) => row.rowKey))

  const myRemoved = new Set(
    [...input.base.keys()].filter((key) => !myKeys.has(key)),
  )

  const merged = input.serverRows
    .filter((row) => !myRemoved.has(row.rowKey))
    .map((row) =>
      mineChanged.has(row.rowKey) ? (myByKey.get(row.rowKey) ?? row) : row,
    )

  const present = new Set(merged.map((row) => row.rowKey))

  for (const row of input.mine) {
    if (!input.base.has(row.rowKey) && !present.has(row.rowKey)) {
      merged.push(row)
    }
  }

  return merged
}

export function isStaleRevision(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A caught transport rejection is external; DataClientError/Error establish its message contract immediately.
  error: unknown,
): boolean {
  if (error instanceof DataClientError) return error.code === 'SB001'
  const message = error instanceof Error ? error.message : String(error)

  return /stale dataset schema version revision/i.test(message)
}

export function isApprovalLock(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- A caught transport rejection is external; DataClientError/Error establish its message contract immediately.
  error: unknown,
): boolean {
  if (error instanceof DataClientError) return error.code === 'SB085'
  const message = error instanceof Error ? error.message : String(error)

  return /locked while approval is pending/i.test(message)
}
