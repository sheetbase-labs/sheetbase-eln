import type { CanonicalSheetGridMatrix } from '#/lib/canonical-sheet-grid'
import type { OfflineEdit } from '#/lib/offline/store'

export function overlayOfflineSheetEdits(
  matrix: CanonicalSheetGridMatrix,
  sheetInstanceId: string,
  edits: readonly OfflineEdit[],
): CanonicalSheetGridMatrix {
  const mine = edits.filter(
    (edit) =>
      (edit.kind === 'cell' || edit.kind === 'row') &&
      edit.sheetInstanceId === sheetInstanceId,
  )

  if (mine.length === 0) return matrix

  const columnIndex = new Map(
    matrix.columns.map((column, index) => [column.id, index] as const),
  )

  const rowIndex = new Map(
    matrix.rowKeys.map((key, index) => [key, index] as const),
  )

  const rowKeys = [...matrix.rowKeys]
  const rowKinds = [...matrix.rowKinds]
  const data = matrix.data.map((row) => [...row])

  for (const edit of mine) {
    if (edit.kind === 'row') {
      if (edit.rowKey && rowIndex.has(edit.rowKey)) continue

      const row: CanonicalSheetGridMatrix['data'][number] = matrix.columns.map(
        () => null,
      )

      for (const [columnId, value] of Object.entries(edit.values)) {
        const index = columnIndex.get(columnId)

        if (index !== undefined) row[index] = value
      }

      if (edit.rowKey) rowIndex.set(edit.rowKey, rowKeys.length)
      rowKeys.push(edit.rowKey ?? `offline-row:${edit.id}`)
      rowKinds.push('local')
      data.push(row)
    } else if (edit.kind === 'cell') {
      const row = rowIndex.get(edit.rowId)
      const column = columnIndex.get(edit.columnId)

      if (row === undefined || column === undefined) continue
      data[row][column] = edit.value
    }
  }

  return { ...matrix, rowKeys, rowKinds, data }
}
