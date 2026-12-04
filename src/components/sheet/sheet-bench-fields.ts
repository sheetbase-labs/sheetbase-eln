import { t } from '#/copy'
import type { CanonicalSheetGridColumn } from '#/lib/canonical-sheet-grid'
import type { SheetbaseGridCellValue } from './sheetbase-grid'

export function benchReadOnlyReason(
  column: CanonicalSheetGridColumn,
  canWrite: boolean,
): string | null {
  if (column.origin === 'calculation')
    return t('notebook.sheetBench.calculated')

  if (!canWrite) return t('notebook.sheetBench.viewOnly')

  if (column.presentation.kind === 'record-picker')
    return t('notebook.sheetBench.linkedRecord')

  if (!column.editable) return t('notebook.sheetBench.fromDataset')

  return null
}

export function benchRange(column: CanonicalSheetGridColumn): string | null {
  const validation = column.field?.validation
  const unit = column.field?.quantity?.storageUnit
  const min = validation?.min
  const max = validation?.max

  if (min === undefined && max === undefined) return null

  const suffix = unit ? ` ${unit}` : ''

  if (min !== undefined && max !== undefined)
    return t('notebook.sheetBench.rangeBetween', {
      min,
      max,
      unit: suffix,
    })

  return min !== undefined
    ? t('notebook.sheetBench.rangeAtLeast', { min, unit: suffix })
    : t('notebook.sheetBench.rangeAtMost', { max: max ?? '', unit: suffix })
}

export function benchRangeBreach(
  column: Pick<CanonicalSheetGridColumn, 'field'>,
  text: string,
): string | null {
  const { min, max } = column.field?.validation ?? {}

  if ((min === undefined && max === undefined) || text.trim() === '')
    return null

  const value = Number(text)

  if (!Number.isFinite(value)) return null

  const storageUnit = column.field?.quantity?.storageUnit
  const unit = storageUnit ? ` ${storageUnit}` : ''
  const below = min !== undefined && value < min
  const above = max !== undefined && value > max

  if (!below && !above) return null

  if (min !== undefined && max !== undefined)
    return t(
      above
        ? 'notebook.sheetBench.aboveRange'
        : 'notebook.sheetBench.belowRange',
      { min, max, unit },
    )

  if (max !== undefined && above)
    return t('notebook.sheetBench.aboveMax', { max, unit })

  return t('notebook.sheetBench.belowMin', { min: String(min), unit })
}

export function outOfRange(
  column: CanonicalSheetGridColumn | undefined,
  value: SheetbaseGridCellValue | undefined,
): boolean {
  if (!column) return false

  return benchRangeBreach(column, benchInputText(value)) !== null
}

export function benchInputText(
  value: SheetbaseGridCellValue | undefined,
): string {
  if (value === null || value === undefined) return ''

  if (value instanceof Date) return value.toISOString()

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- A grid cell value is a closed union; typeof picks its member.
  if (typeof value === 'number') {
    const size = Math.abs(value)

    return size !== 0 && (size >= 1e7 || size < 1e-4)
      ? value.toExponential().replace('e+', 'e')
      : String(value)
  }

  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- A grid cell value is a closed union; typeof picks its member.
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}
