import { z } from 'zod'

import { createDataClient } from './data-client'
import type { DataClient } from './data-client'
import { pipelineJsonValueSchema } from './pipelines/types'

const changeSchema = z.object({
  at: z.string(),
  actorUserId: z.string().nullable(),
  source: z.enum(['sheet', 'dataset', 'unit']),
  rowKey: z.string().nullable(),
  fieldId: z.string(),
  datasetId: z.string().nullable(),
  datasetRowId: z.string().nullable(),
  before: pipelineJsonValueSchema,
  after: pipelineJsonValueSchema,
  beforeKnown: z.boolean(),
  reason: z.string().nullable(),
})

export type SheetCellChange = z.infer<typeof changeSchema>

export async function fetchSheetCellHistory(
  instanceId: string,
  client: DataClient = createDataClient(),
): Promise<SheetCellChange[]> {
  return z.array(changeSchema).parse(
    await client.rpc<unknown>('sheet_cell_history', {
      p_instance_id: instanceId,
    }),
  )
}

export function datasetCellKey(
  datasetId: string,
  rowId: string,
  fieldId: string,
): string {
  return `${datasetId}|${rowId}|${fieldId}`
}

export interface GridCellAddress {
  rowKey: string
  columnId: string
}

export interface PlacedSheetCellChange extends SheetCellChange {
  cell: GridCellAddress
}

export function placeSheetCellChanges(
  changes: readonly SheetCellChange[],
  input: {
    columnIds: ReadonlySet<string>
    rowKeys: ReadonlySet<string>
    datasetCells: ReadonlyMap<string, GridCellAddress>
  },
): PlacedSheetCellChange[] {
  return changes.flatMap((change) => {
    // A unit belongs to a whole column, not to a cell.
    if (change.source === 'unit') return []

    if (change.source === 'sheet') {
      return change.rowKey &&
        input.rowKeys.has(change.rowKey) &&
        input.columnIds.has(change.fieldId)
        ? [
            {
              ...change,
              cell: { rowKey: change.rowKey, columnId: change.fieldId },
            },
          ]
        : []
    }

    const cell =
      change.datasetId && change.datasetRowId
        ? input.datasetCells.get(
            datasetCellKey(
              change.datasetId,
              change.datasetRowId,
              change.fieldId,
            ),
          )
        : undefined

    return cell ? [{ ...change, cell }] : []
  })
}

export function unitChanges(
  changes: readonly SheetCellChange[],
): SheetCellChange[] {
  return changes.filter((change) => change.source === 'unit')
}

function startOfDay(now: Date): number {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)

  return day.getTime()
}

export function changedToday(change: SheetCellChange, now: Date): boolean {
  return Date.parse(change.at) >= startOfDay(now)
}

export function cellAddressKey(cell: GridCellAddress): string {
  return `${cell.rowKey}|${cell.columnId}`
}

export function valuesBeforeToday(
  changes: readonly PlacedSheetCellChange[],
  now: Date,
): Map<string, SheetCellChange['before']> {
  const before = new Map<string, SheetCellChange['before']>()

  for (const change of changes) {
    if (!changedToday(change, now)) continue
    const key = cellAddressKey(change.cell)

    if (change.beforeKnown) before.set(key, change.before)
    else before.delete(key)
  }

  return before
}
