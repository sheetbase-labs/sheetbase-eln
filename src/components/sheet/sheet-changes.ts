import { useCallback, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { z } from 'zod'

import { t } from '#/copy'
import type { CanonicalSheetGridMatrix } from '#/lib/canonical-sheet-grid'
import { formatDate, formatTime } from '#/lib/format-date'
import type { ProjectedBoundRow } from '#/lib/sheet-bound-columns'
import {
  cellAddressKey,
  changedToday,
  datasetCellKey,
  fetchSheetCellHistory,
  placeSheetCellChanges,
  unitChanges,
  valuesBeforeToday,
} from '#/lib/sheet-cell-history'
import type {
  GridCellAddress,
  PlacedSheetCellChange,
  SheetCellChange,
} from '#/lib/sheet-cell-history'
import { useUserNames } from '#/lib/user-names'
import type { SheetChangeRow } from './sheet-changes-panel'
import type {
  SheetbaseGridCellValue,
  SheetbaseGridColumn,
} from './sheetbase-grid'

const SHOW_CHANGES_KEY = 'sheetbase.sheet.changes'

function readShowChanges(): boolean {
  try {
    return globalThis.localStorage.getItem(SHOW_CHANGES_KEY) === 'on'
  } catch {
    return false
  }
}

function writeShowChanges(on: boolean): void {
  try {
    if (on) globalThis.localStorage.setItem(SHOW_CHANGES_KEY, 'on')
    else globalThis.localStorage.removeItem(SHOW_CHANGES_KEY)
  } catch {
    // Storage can be off (private windows); the choice then lasts the visit.
  }
}

export function cellDisplayText(
  value: SheetbaseGridCellValue | undefined,
  column: SheetbaseGridColumn | undefined,
): string {
  if (value === null || value === undefined || value === '') return ''

  const shown = column?.displayText?.(value)

  if (shown !== undefined) return shown

  if (value instanceof Date) return value.toISOString()

  return value instanceof Object ? JSON.stringify(value) : String(value)
}

function datasetCells(
  rows: readonly ProjectedBoundRow[] | undefined,
): Map<string, GridCellAddress> {
  const cells = new Map<string, GridCellAddress>()

  for (const row of rows ?? []) {
    for (const [columnId, state] of Object.entries(row.values)) {
      const source = state.provenance

      if (source.sourceKind !== 'dataset' || !source.sourceRowId) continue
      cells.set(
        datasetCellKey(
          source.sourceDatasetId,
          source.sourceRowId,
          source.sourceFieldId,
        ),
        { rowKey: row.rowKey, columnId },
      )
    }
  }

  return cells
}

function changeWhen(change: PlacedSheetCellChange, now: Date): string {
  return changedToday(change, now)
    ? formatTime(change.at)
    : formatDate(change.at, { year: false })
}

export function useSheetChanges({
  instanceId,
  revision,
  matrix,
  boundRows,
  gridColumns,
  selected,
}: {
  instanceId: string
  revision: number
  matrix: CanonicalSheetGridMatrix
  boundRows: readonly ProjectedBoundRow[] | undefined
  gridColumns: readonly SheetbaseGridColumn[]
  selected: { row: number; col: number } | null
}) {
  const [showChanges, setShowChangesState] = useState(readShowChanges)

  const setShowChanges = useCallback((next: boolean) => {
    setShowChangesState(next)
    writeShowChanges(next)
  }, [])

  const history = useQuery({
    queryKey: ['sheet-cell-history', instanceId, revision],
    queryFn: () => fetchSheetCellHistory(instanceId),
    enabled: showChanges,
    placeholderData: (previous) => previous,
  })

  const placed = useMemo(
    () =>
      placeSheetCellChanges(history.data ?? [], {
        columnIds: new Set(matrix.columns.map((column) => column.id)),
        rowKeys: new Set(matrix.rowKeys),
        datasetCells: datasetCells(boundRows),
      }),
    [history.data, matrix, boundRows],
  )

  const names = useUserNames(
    useMemo(
      () =>
        [...placed, ...unitChanges(history.data ?? [])].flatMap(
          (change) => change.actorUserId ?? [],
        ),
      [placed, history.data],
    ),
  )

  const nameById = names.names

  const position = useMemo(() => {
    const rows = new Map(matrix.rowKeys.map((key, index) => [key, index]))

    const columns = new Map(
      matrix.columns.map((column, index) => [column.id, index]),
    )

    return { rows, columns }
  }, [matrix])

  const unitRows = useMemo<Array<{ at: string; row: SheetChangeRow }>>(() => {
    const now = new Date()

    return unitChanges(history.data ?? []).flatMap((change, index) => {
      const column = matrix.columns.find((item) => item.id === change.fieldId)

      if (!column) return []

      const unit = (value: SheetCellChange['before']) =>
        z.string().catch('').parse(value)

      return [
        {
          at: change.at,
          row: {
            id: `unit-${change.at}-${index}`,
            cellKey: `unit|${change.fieldId}`,
            who: change.actorUserId
              ? (names.names[change.actorUserId] ??
                t('notebook.sheetChanges.someone'))
              : t('notebook.sheetChanges.someone'),
            when: changedToday(change, now)
              ? formatTime(change.at)
              : formatDate(change.at, { year: false }),
            cell: t('notebook.sheetChanges.unitLabel', {
              column: column.label,
            }),
            before: unit(change.before),
            after: unit(change.after),
            beforeKnown: true,
            reason: null,
          },
        },
      ]
    })
  }, [history.data, matrix, names.names])

  const rows = useMemo<SheetChangeRow[]>(() => {
    const now = new Date()

    const cellRows = placed.map((change, index) => {
      const rowIndex = position.rows.get(change.cell.rowKey) ?? 0
      const columnIndex = position.columns.get(change.cell.columnId) ?? 0
      const column = gridColumns[columnIndex]

      return {
        id: `${change.at}-${index}`,
        cellKey: cellAddressKey(change.cell),
        who: change.actorUserId
          ? (nameById[change.actorUserId] ?? t('notebook.sheetChanges.someone'))
          : t('notebook.sheetChanges.someone'),
        when: changeWhen(change, now),
        cell: t('notebook.sheetChanges.cellLabel', {
          row: rowIndex + 1,
          column: matrix.columns[columnIndex]?.label ?? '',
        }),
        before: cellDisplayText(change.before, column),
        after: cellDisplayText(change.after, column),
        beforeKnown: change.beforeKnown,
        reason: change.reason,
      }
    })

    return [
      ...cellRows.map((row, index) => ({ at: placed[index]?.at ?? '', row })),
      ...unitRows,
    ]
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .map((item) => item.row)
  }, [placed, position, gridColumns, matrix, nameById, unitRows])

  const today = useMemo(() => {
    const now = new Date()
    const changes = placed.filter((change) => changedToday(change, now))

    return {
      changes: changes.length,
      cells: new Set(changes.map((change) => cellAddressKey(change.cell))).size,
    }
  }, [placed])

  const before = useMemo(() => valuesBeforeToday(placed, new Date()), [placed])

  const cellBefore = useCallback(
    (rowIndex: number, columnId: string): string | undefined => {
      const rowKey = matrix.rowKeys[rowIndex]

      if (!rowKey) return undefined
      const key = cellAddressKey({ rowKey, columnId })

      if (!before.has(key)) return undefined
      const columnIndex = position.columns.get(columnId) ?? -1
      const column = gridColumns[columnIndex]
      const was = cellDisplayText(before.get(key), column)

      const now = cellDisplayText(matrix.data[rowIndex]?.[columnIndex], column)

      return was === '' || was === now ? undefined : was
    },
    [before, matrix, position, gridColumns],
  )

  const selectedKey = useMemo(() => {
    if (!selected) return null
    const rowKey = matrix.rowKeys[selected.row]
    const columnId = matrix.columns[selected.col]?.id

    return rowKey && columnId ? cellAddressKey({ rowKey, columnId }) : null
  }, [selected, matrix])

  const selectedCell = useMemo(() => {
    if (!selected || !selectedKey) return null
    const column = matrix.columns.at(selected.col)

    if (!column) return null

    return {
      title: t('notebook.sheetChanges.cellLabel', {
        row: selected.row + 1,
        column: column.label,
      }),
      value: cellDisplayText(
        matrix.data[selected.row]?.[selected.col],
        gridColumns[selected.col],
      ),
      rows: rows.filter((row) => row.cellKey === selectedKey),
    }
  }, [selected, selectedKey, matrix, gridColumns, rows])

  const cellPosition = useCallback(
    (cellKey: string) => {
      const change = placed.find(
        (item) => cellAddressKey(item.cell) === cellKey,
      )

      if (!change) return null
      const row = position.rows.get(change.cell.rowKey)
      const col = position.columns.get(change.cell.columnId)

      return row === undefined || col === undefined ? null : { row, col }
    },
    [placed, position],
  )

  return {
    showChanges,
    setShowChanges,
    changeRows: rows,
    changesToday: today.cells,
    changeCountToday: today.changes,
    cellBefore: showChanges && before.size > 0 ? cellBefore : undefined,
    selectedChangeKey: selectedKey,
    selectedCellHistory: selectedCell,
    changeCellPosition: cellPosition,
  }
}
