import {
  censoredSubstitute,
  DEFAULT_CENSORED_POLICY,
  numbersWithLimits,
  parseCensored,
} from './censored-value'
import type { CensoredPolicy, LimitNote } from './censored-value'
import { z } from 'zod'

import type { DataClient } from './data-client'
import { CHART_SPEC_VERSION } from './chart-spec'
import type { ChartColumn, ChartRow, ChartSpec, ChartType } from './chart-spec'
import { CHART_ROW_ID_KEY } from './visualisation-pipeline'
import {
  fetchSheetInstances,
  sheetInstanceDataClient,
  sheetInstanceFromWire,
} from './sheet-instance-data'
import type { SheetInstance } from './sheet-instance-data'
import type { SheetLocalValue } from './sheet-instance'

/** The part of a sheet a chart reads: its state, live or frozen. */
export type SheetState = Pick<SheetInstance, 'state'>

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
  /** How results at a limit (such as <LOD) were counted, per column. */
  limits: LimitNote[]
}

const jsonRecord = z.record(z.string(), z.json())

const unitMetadata = z.object({ symbol: z.string().optional() }).catch({})

/** The axis unit, left out entirely when the column has none. */
function unitField(unit: ChartColumn['unit']): { unit?: string } {
  const { symbol } = unitMetadata.parse(unit)

  return symbol === undefined ? {} : { unit: symbol }
}

const numberText = z
  .string()
  .trim()
  .min(1)
  .refine((text) => Number.isFinite(Number(text)))
  .transform(Number)

const numberCell = z.union([z.number().finite(), numberText])

/** A number, or a result at a limit such as <0.5. */
function isNumberOrLimit(value: SheetLocalValue) {
  return numberCell.safeParse(value).success || parseCensored(value) !== null
}

/**
 * The number a cell holds, whether it was pasted as text or typed and saved as
 * a number, or null when it is anything else.
 */
export function numberFromText(value: SheetLocalValue): number | null {
  const parsed = numberCell.safeParse(value)

  return parsed.success ? parsed.data : null
}

/** Nothing, or only the dash a sheet shows for a value not yet measured. */
const blankText = z.string().regex(/^[\s\-\u2012-\u2015\u2212]*$/)

/** A cell with no value: a column of numbers can have gaps. */
function isBlankCell(value: SheetLocalValue) {
  return value === null || blankText.safeParse(value).success
}

/**
 * Pasted columns are stored as text. A text column whose every filled cell reads as a
 * number is plotted, and saved to a dataset, as a number.
 */
export function numericTextFieldIds(instance: SheetState): Set<string> {
  const candidates = new Map<string, boolean>()

  for (const field of instance.state.localFields)
    if (field.logicalType === 'text') candidates.set(field.fieldId, false)

  for (const cells of Object.values(instance.state.localValues))
    for (const [fieldId, value] of Object.entries(cells)) {
      if (!candidates.has(fieldId) || isBlankCell(value)) continue

      if (!isNumberOrLimit(value)) candidates.delete(fieldId)
      else if (numberFromText(value) !== null) candidates.set(fieldId, true)
    }

  return new Set([...candidates].flatMap(([id, seen]) => (seen ? [id] : [])))
}

/**
 * Every column that holds numbers: those typed as a number, and text columns whose
 * filled cells all read as numbers. Either may hold results at a limit.
 */
export function numberFieldIds(instance: SheetState): Set<string> {
  const ids = numericTextFieldIds(instance)

  for (const field of instance.state.localFields)
    if (field.logicalType === 'decimal' || field.logicalType === 'integer')
      ids.add(field.fieldId)

  return ids
}

/** Columns a chart can use: the sheet's own columns, in display order. */
export function sheetChartColumns(instance: SheetState): ChartColumn[] {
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
export function sheetChartRows(
  instance: SheetState,
  policy: CensoredPolicy = DEFAULT_CENSORED_POLICY,
): ChartRow[] {
  const numeric = numberFieldIds(instance)

  return Object.entries(instance.state.localValues).map(([rowKey, values]) => {
    const row: ChartRow = { [CHART_ROW_ID_KEY]: rowKey }

    for (const [fieldId, value] of Object.entries(values)) {
      const cell = Array.isArray(value) ? (value.at(0) ?? null) : value

      row[fieldId] = numeric.has(fieldId) ? numberWithLimit(cell, policy) : cell
    }

    return row
  })
}

/** A cell's number, counting a result at a limit under the policy. */
function numberWithLimit(
  value: SheetLocalValue,
  policy: CensoredPolicy,
): number | null {
  const number = numberFromText(value)

  if (number !== null) return number
  const limited = parseCensored(value)

  return limited ? censoredSubstitute(limited, policy) : null
}

/** Per column, how many results sit at a limit. */
export function sheetLimitNotes(
  instance: SheetState,
  policy: CensoredPolicy = DEFAULT_CENSORED_POLICY,
): LimitNote[] {
  const numeric = numberFieldIds(instance)
  const notes: LimitNote[] = []

  for (const field of instance.state.localFields) {
    if (!numeric.has(field.fieldId)) continue

    const cells = Object.values(instance.state.localValues).map((values) => {
      const cell = values[field.fieldId]

      return Array.isArray(cell) ? (cell.at(0) ?? null) : (cell ?? null)
    })

    const { note } = numbersWithLimits(
      field.label,
      cells,
      policy,
      field.fieldId,
    )

    if (note) notes.push(note)
  }

  return notes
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
    limits: sheetLimitNotes(instance),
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

function isNumberColumn(column: ChartColumn) {
  return column.logicalType === 'integer' || column.logicalType === 'decimal'
}

/**
 * The x and y columns of a sheet's first chart: two number columns plot
 * against each other, and one number column is labelled by the first other
 * column.
 */
function defaultAxisColumns(columns: ChartColumn[]) {
  const numbers = columns.filter(isNumberColumn)
  const label = columns.find((column) => !isNumberColumn(column))

  if (numbers.length >= 2) return [numbers[0], numbers[1]]

  if (numbers.length === 1 && label) return [label, numbers[0]]

  return [columns.at(0), columns.at(1) ?? columns.at(0)]
}

export function chartSpecForColumns(
  datasetId: string,
  type: ChartType,
  columns: ChartColumn[],
): ChartSpec {
  const [xCol, yCol] = defaultAxisColumns(columns)

  return {
    specVersion: CHART_SPEC_VERSION,
    type,
    datasets: [{ datasetId }],
    fields: {
      x: xCol ? { fieldId: xCol.id } : null,
      y: yCol ? { fieldId: yCol.id } : { fieldId: '' },
      series: null,
      color: null,
      size: null,
      facet: null,
    },
    filters: [],
    transformations: [],
    typeParams: {},
    display: {
      axes: {
        x: {
          label: xCol?.label ?? 'x',
          scale: 'linear',
          ...unitField(xCol?.unit),
        },
        y: {
          label: yCol?.label ?? 'y',
          scale: 'linear',
          ...unitField(yCol?.unit),
        },
      },
      series: [],
      legend: { visible: true },
    },
    overlays: { errorBars: null },
  }
}

/** A chart block for a notebook sheet: plots its first two number columns. */
export function sheetChartBlockPayload(instance: SheetInstance) {
  const columns = sheetChartColumns(instance)

  const numberCount = columns.filter(isNumberColumn).length

  const spec = chartSpecForColumns(
    instance.id,
    numberCount === 1 ? 'strip' : 'line',
    columns,
  )

  const payload = {
    title: instance.name,
    spec: {
      ...spec,
      datasets: [{ datasetId: instance.id, sourceKind: 'sheet' }],
    },
  }

  return jsonRecord.parse(payload)
}
