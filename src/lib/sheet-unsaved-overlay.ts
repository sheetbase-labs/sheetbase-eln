import type { SheetbaseGridCellValue } from '#/components/sheet/sheetbase-grid'
import type { CanonicalSheetGridMatrix } from '#/lib/canonical-sheet-grid'
import { toJson } from '#/lib/json'

export interface UnsavedCell {
  rowKey: string
  columnId: string
  value: SheetbaseGridCellValue
}

const COMPOSED_ROW = 'sb-row-v1:'

const sameValue = <A, B>(a: A, b: B) =>
  JSON.stringify(toJson(a)) === JSON.stringify(toJson(b))

/**
 * Lays values that are not saved yet over the stored sheet, with unsaved new
 * rows at its end. Once the stored sheet holds every value, it is returned as
 * it is and nothing is redrawn.
 */
export function overlayUnsavedCells(
  matrix: CanonicalSheetGridMatrix,
  cells: readonly UnsavedCell[],
): CanonicalSheetGridMatrix {
  if (cells.length === 0) return matrix

  const columnAt = new Map(
    matrix.columns.map((column, index) => [column.id, index] as const),
  )

  const storedAt = new Map(
    matrix.rowKeys.map((key, index) => [key, index] as const),
  )

  const unsaved = cells.filter(({ rowKey, columnId, value }) => {
    const column = columnAt.get(columnId)
    const row = storedAt.get(rowKey)

    if (column === undefined) return false

    return row === undefined || !sameValue(matrix.data[row][column], value)
  })

  if (unsaved.length === 0) return matrix

  const rowKeys = [...matrix.rowKeys]
  const rowKinds = [...matrix.rowKinds]
  const data = matrix.data.map((row) => [...row])

  const added = [...new Set(unsaved.map((cell) => cell.rowKey))]
    .filter((rowKey) => !storedAt.has(rowKey))
    .sort()

  for (const rowKey of added) {
    rowKeys.push(rowKey)
    rowKinds.push('local')
    data.push(matrix.columns.map(() => null))
  }

  const rowAt = new Map(rowKeys.map((key, index) => [key, index] as const))

  for (const { rowKey, columnId, value } of unsaved) {
    const row = rowAt.get(rowKey)
    const column = columnAt.get(columnId)

    if (row !== undefined && column !== undefined)
      data[row][column] = toJson(value)
  }

  return { ...matrix, rowKeys, rowKinds, data }
}

/**
 * The order to draw rows in, so that a row on screen stays where it is. The
 * database sorts rows by key, and a row added through the API can have any key,
 * so a new row could otherwise jump above others as its save lands, under the
 * person typing across it. Rows from a dataset keep the dataset's order.
 */
export function steadyRowOrder(
  drawn: readonly string[],
  rowKeys: readonly string[],
): readonly string[] {
  const here = new Set(rowKeys)
  const before = new Set(drawn)
  const typed = (key: string) => !key.startsWith(COMPOSED_ROW)

  const order = [
    ...rowKeys.filter((key) => !typed(key)),
    ...drawn.filter((key) => typed(key) && here.has(key)),
    ...rowKeys.filter((key) => typed(key) && !before.has(key)),
  ]

  return order.length === drawn.length &&
    order.every((key, index) => key === drawn[index])
    ? drawn
    : order
}

export function arrangeRows(
  matrix: CanonicalSheetGridMatrix,
  order: readonly string[],
): CanonicalSheetGridMatrix {
  if (order.every((key, index) => key === matrix.rowKeys[index])) return matrix

  const rowAt = new Map(
    matrix.rowKeys.map((key, index) => [key, index] as const),
  )

  const rows = order.flatMap((key) => rowAt.get(key) ?? [])

  return {
    ...matrix,
    rowKeys: rows.map((row) => matrix.rowKeys[row]),
    rowKinds: rows.map((row) => matrix.rowKinds[row]),
    data: rows.map((row) => matrix.data[row]),
  }
}
