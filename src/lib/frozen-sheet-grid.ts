import { z } from 'zod'

import { formatNumber } from './format-numbers'
import { composedRowKeySchema } from './sheet-instance'

const jsonValue = z.json()

type FrozenJson = z.output<typeof jsonValue>

const jsonObject = z.record(z.string(), jsonValue)

export type FrozenSheetState = z.output<typeof jsonObject>

export type FrozenSheetGridColumn = {
  id: string
  label: string
}

export type FrozenSheetGrid = {
  columns: FrozenSheetGridColumn[]
  rows: string[][]

  rowKeys: string[] | null
}

export type FrozenComposedGrid = {
  columns?: Array<{ id?: FrozenJson; label?: FrozenJson }>
  rows?: FrozenJson
  rowKeys?: FrozenJson
  fields?: FrozenJson
}

const stringValue = z.string()
const booleanValue = z.boolean()
const numberValue = z.number()

const localFieldSchema = z.object({
  fieldId: z.string(),
  key: z.string().optional(),
  label: z.string().optional(),
  quantity: z
    .object({ storageUnit: z.string() })
    .nullable()
    .optional()
    .catch(undefined),
})

const localFieldsSchema = z
  .array(jsonValue)
  .catch([])
  .transform((entries) =>
    entries.flatMap((entry) => {
      const field = localFieldSchema.safeParse(entry)

      return field.success ? [field.data] : []
    }),
  )

const stringListSchema = z
  .array(jsonValue)
  .catch([])
  .transform((items) =>
    items.flatMap((item) => {
      const text = stringValue.safeParse(item)

      return text.success ? [text.data] : []
    }),
  )

function asRecord(value: FrozenJson | undefined): FrozenSheetState | null {
  const parsed = jsonObject.safeParse(value)

  return parsed.success ? parsed.data : null
}

export function formatFrozenCell<Value>(value: Value): string {
  if (value === null || value === undefined) return ''

  const flag = booleanValue.safeParse(value)

  if (flag.success) return flag.data ? 'Yes' : 'No'

  const number = numberValue.safeParse(value)

  if (number.success)
    return Number.isFinite(number.data) ? formatNumber(number.data) : ''

  const text = stringValue.safeParse(value)

  if (text.success) return text.data

  if (Array.isArray(value)) {
    return value
      .map((item) => formatFrozenCell(item))
      .filter(Boolean)
      .join(', ')
  }

  return ''
}

/** The unit of each column that has one, by column id. */
function columnUnits(...lists: Array<FrozenJson | undefined>) {
  const units = new Map<string, string>()

  for (const list of lists)
    for (const field of localFieldsSchema.parse(list)) {
      const unit = field.quantity?.storageUnit.trim()

      if (unit) units.set(field.fieldId, unit)
    }

  return units
}

/** A reviewer signs what the table shows, so a column's unit is in its name. */
function withUnit(label: string, unit: string | undefined): string {
  return unit ? `${label} (${unit})` : label
}

function columnLabel(
  label: FrozenJson | undefined,
  key: FrozenJson | undefined,
): string {
  const declared = stringValue.safeParse(label)

  if (declared.success && declared.data.trim()) return declared.data

  const fallback = stringValue.safeParse(key)

  return fallback.success ? fallback.data : 'Column'
}

export function frozenSheetGridFromState(
  state: FrozenSheetState,
): FrozenSheetGrid {
  const fields = localFieldsSchema.parse(state.localFields)
  const byId = new Map(fields.map((field) => [field.fieldId, field]))

  const presentation = asRecord(state.presentation) ?? {}
  const columnOrder = stringListSchema.parse(presentation.columnOrder)
  const requestedOrder = new Set(columnOrder)
  const hidden = new Set(stringListSchema.parse(presentation.hiddenColumnIds))

  const orderedIds = [
    ...columnOrder.filter((id) => byId.has(id) && !hidden.has(id)),
    ...fields
      .map((field) => field.fieldId)
      .filter((id) => !hidden.has(id) && !requestedOrder.has(id)),
  ]

  const units = columnUnits(state.localFields)

  const columns = orderedIds.map((id) => {
    const field = byId.get(id)

    return {
      id,
      label: withUnit(columnLabel(field?.label, field?.key), units.get(id)),
    }
  })

  const localValues = asRecord(state.localValues) ?? {}

  const rows = Object.keys(localValues).map((rowKey) => {
    const row = asRecord(localValues[rowKey]) ?? {}

    return columns.map((column) => formatFrozenCell(row[column.id]))
  })

  return { columns, rows, rowKeys: null }
}

export function frozenSheetGridFromEvidence(evidence: {
  instanceState: FrozenSheetState
  composedGrid?: FrozenComposedGrid | null
}): FrozenSheetGrid {
  const grid = evidence.composedGrid

  if (grid && Array.isArray(grid.columns) && grid.columns.length > 0) {
    const units = columnUnits(grid.fields, evidence.instanceState.localFields)

    const columns = grid.columns.flatMap((column) => {
      const id = stringValue.safeParse(column.id)

      if (!id.success) return []

      return [
        {
          id: id.data,
          label: withUnit(
            columnLabel(column.label, undefined),
            units.get(id.data),
          ),
        },
      ]
    })

    const rows = Array.isArray(grid.rows)
      ? grid.rows.map((row) =>
          Array.isArray(row)
            ? row.map((cell) => formatFrozenCell(cell))
            : columns.map(() => ''),
        )
      : []

    const identities = z
      .array(z.union([z.uuid(), composedRowKeySchema]))
      .safeParse(grid.rowKeys)

    const rowKeys =
      identities.success &&
      identities.data.length === rows.length &&
      new Set(identities.data).size === rows.length
        ? identities.data
        : null

    return { columns, rows, rowKeys }
  }

  return frozenSheetGridFromState(evidence.instanceState)
}
