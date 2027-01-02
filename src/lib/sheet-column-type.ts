import { validateCanonicalCell } from './canonical-sheet-grid'
import { cellNumber, isLimitedResult } from './entered-number'
import type { SheetInstance } from './sheet-instance-data'

/** A column that belongs to one sheet. */
export type SheetLocalField = SheetInstance['state']['localFields'][number]

/** The types a column of text can be set to; every other type stays as it is. */
export const SETTABLE_COLUMN_TYPES = [
  'text',
  'decimal',
  'boolean',
  'time',
  'duration',
  'well',
  'person',
] as const

export type SettableColumnType = (typeof SETTABLE_COLUMN_TYPES)[number]

/** A column of text can become any of these; a typed column keeps its type. */
export function columnTypeChoices(
  field: Pick<SheetLocalField, 'logicalType'>,
): readonly SettableColumnType[] {
  if (field.logicalType === 'text') return SETTABLE_COLUMN_TYPES
  const same = SETTABLE_COLUMN_TYPES.find((type) => type === field.logicalType)

  return same ? [same] : []
}

export type ColumnChangePlan =
  | { ok: true; field: SheetLocalField }
  | { ok: false; reason: 'values'; count: number; examples: string[] }

/**
 * The column as it would be after the change, or why it cannot be: every value
 * already in it has to be valid for the new type, because the sheet checks the
 * values it holds before it accepts the change. The unit belongs to a number.
 */
export function planColumnChange(input: {
  field: SheetLocalField
  type: SettableColumnType
  unit: string
  values: readonly unknown[]
}): ColumnChangePlan {
  const unit = input.type === 'decimal' ? input.unit.trim() : ''

  const field: SheetLocalField = {
    ...input.field,
    logicalType: input.type,
    quantity: unit
      ? { kind: 'quantity', dimension: unit, storageUnit: unit }
      : null,
  }

  const bad = input.values.filter(
    (value) =>
      value !== null &&
      value !== undefined &&
      value !== '' &&
      // Stored as it is, so with a unit too it has to be a number already.
      ((input.type === 'decimal' &&
        cellNumber(value) === null &&
        !isLimitedResult('decimal', value)) ||
        validateCanonicalCell(field, value) !== null),
  )

  if (bad.length > 0)
    return {
      ok: false,
      reason: 'values',
      count: bad.length,
      examples: bad.slice(0, 3).map((value) => String(value)),
    }

  return { ok: true, field }
}
