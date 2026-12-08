import { z } from 'zod'

import type { DataClient } from './data-client'
import type { ChartColumn, ChartRow } from './chart-spec'
import { CHART_ROW_ID_KEY } from './visualisation-pipeline'
import {
  fetchSheetInstances,
  sheetInstanceDataClient,
  sheetInstanceFromWire,
} from './sheet-instance-data'
import type { SheetInstance } from './sheet-instance-data'
import type { SheetLocalValue } from './sheet-instance'

/** A notebook sheet offered to the chart block beside datasets. */
export interface ChartSheetSource {
  sheetInstanceId: string
  name: string
  revision: number
  columns: ChartColumn[]
}

export interface ChartSheetData {
  source: ChartSheetSource
  rows: ChartRow[]
}

const numberText = z
  .string()
  .trim()
  .min(1)
  .refine((text) => Number.isFinite(Number(text)))
  .transform(Number)

/** The number a pasted text cell holds, or null when it is anything else. */
export function numberFromText(value: SheetLocalValue): number | null {
  const parsed = numberText.safeParse(value)

  return parsed.success ? parsed.data : null
}

/**
 * Pasted columns are stored as text. A text column whose every value reads as a
 * number is plotted, and saved to a dataset, as a number.
 */
export function numericTextFieldIds(instance: SheetInstance): Set<string> {
  const candidates = new Map<string, boolean>()

  for (const field of instance.state.localFields)
    if (field.logicalType === 'text') candidates.set(field.fieldId, false)

  for (const cells of Object.values(instance.state.localValues))
    for (const [fieldId, value] of Object.entries(cells)) {
      if (!candidates.has(fieldId) || value === null) continue

      if (numberFromText(value) === null) candidates.delete(fieldId)
      else candidates.set(fieldId, true)
    }

  return new Set([...candidates].flatMap(([id, seen]) => (seen ? [id] : [])))
}

/** Columns a chart can use: the sheet's own columns, in display order. */
export function sheetChartColumns(instance: SheetInstance): ChartColumn[] {
  const numeric = numericTextFieldIds(instance)

  const order = new Map(
    instance.state.presentation.columnOrder.map((id, index) => [id, index]),
  )

  return instance.state.localFields
    .map((field, index) => ({
      column: {
        id: field.fieldId,
        label: field.label,
        logicalType: numeric.has(field.fieldId) ? 'decimal' : field.logicalType,
        unit: field.quantity?.storageUnit,
      } satisfies ChartColumn,
      at: order.get(field.fieldId) ?? 1_000 + index,
    }))
    .sort((a, b) => a.at - b.at)
    .map((entry) => entry.column)
}

/** One chart row per sheet row; first value wins for multi-value cells. */
export function sheetChartRows(instance: SheetInstance): ChartRow[] {
  const numeric = numericTextFieldIds(instance)

  return Object.entries(instance.state.localValues).map(([rowKey, values]) => {
    const row: ChartRow = { [CHART_ROW_ID_KEY]: rowKey }

    for (const [fieldId, value] of Object.entries(values)) {
      const cell = Array.isArray(value) ? (value.at(0) ?? null) : value

      row[fieldId] = numeric.has(fieldId) ? numberFromText(cell) : cell
    }

    return row
  })
}

export function sheetChartData(instance: SheetInstance): ChartSheetData {
  return {
    source: {
      sheetInstanceId: instance.id,
      name: instance.name,
      revision: instance.revision,
      columns: sheetChartColumns(instance),
    },
    rows: sheetChartRows(instance),
  }
}

function hasChartableData(instance: SheetInstance) {
  return (
    instance.lifecycle === 'active' &&
    instance.state.localFields.length > 0 &&
    Object.keys(instance.state.localValues).length > 0
  )
}

/** The chartable sheets that live in this notebook. */
export async function fetchChartSheetSources(
  notebookRecordId: string,
  client: DataClient = sheetInstanceDataClient,
): Promise<ChartSheetSource[]> {
  const sheets = await fetchSheetInstances(client)

  return sheets
    .filter(
      (sheet) =>
        sheet.notebookRecordId === notebookRecordId && hasChartableData(sheet),
    )
    .map((sheet) => sheetChartData(sheet).source)
}

export async function fetchChartSheetData(
  client: DataClient,
  sheetInstanceId: string,
): Promise<ChartSheetData | null> {
  const rows = await client.list<unknown>(
    'sheet_instances',
    `?id=eq.${encodeURIComponent(sheetInstanceId)}&lifecycle=eq.active&limit=1`,
  )

  const wire = rows.at(0)

  return wire === undefined ? null : sheetChartData(sheetInstanceFromWire(wire))
}
