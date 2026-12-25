import { z } from 'zod'

import type { ResolvedDataset } from '#/lib/chart-data'
import type { ChartSpec } from '#/lib/chart-spec'
import { filterRowsByFlags } from '#/lib/dataset-flags'
import { t } from '#/copy'
import type { DatasetCellInput, DatasetRowInput } from '#/lib/dataset-product'

export interface SeriesSummaryRow {
  series: string
  rows: number

  ranges: Record<string, string>
}

function numeric(value: DatasetCellInput | undefined): number | null {
  const direct = z.number().safeParse(value).data

  if (direct !== undefined) return Number.isFinite(direct) ? direct : null

  const text = z.string().safeParse(value).data

  if (text === undefined || text.trim() === '') return null

  const parsed = Number(text)

  return Number.isFinite(parsed) ? parsed : null
}

function seriesKey(value: DatasetCellInput | undefined): string {
  const text = z
    .union([z.string(), z.number(), z.boolean()])
    .safeParse(value).data

  return text === undefined ? '—' : String(text)
}

function trim(n: number): string {
  return Number(n.toFixed(2)).toString()
}

export function summariseBySeries(
  rows: readonly DatasetRowInput[],
  seriesFieldId: string,
  columnIds: readonly string[],
): SeriesSummaryRow[] {
  const groups = new Map<string, DatasetRowInput[]>()

  for (const row of rows) {
    const key = seriesKey(row[seriesFieldId])
    groups.set(key, [...(groups.get(key) ?? []), row])
  }

  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([series, members]) => ({
      series,
      rows: members.length,
      ranges: Object.fromEntries(
        columnIds.map((id) => {
          const values = members
            .map((m) => numeric(m[id]))
            .filter((v): v is number => v !== null)

          if (!values.length) return [id, '—']
          const lo = Math.min(...values)
          const hi = Math.max(...values)

          return [id, lo === hi ? trim(lo) : `${trim(lo)}–${trim(hi)}`]
        }),
      ),
    }))
}

export interface SeriesSummary {
  series: ResolvedDataset['source']['columns'][number]
  columns: ResolvedDataset['source']['columns']
  rows: SeriesSummaryRow[]
  excluded: number
}

/** The lowest and highest value of each measured column, per series. */
export function seriesSummary(
  dataset: ResolvedDataset,
  fields: Partial<Pick<ChartSpec['fields'], 'x' | 'series'>> | undefined,
  excludeFlagged = true,
): SeriesSummary | null {
  const series = dataset.source.columns.find(
    (column) => column.id === fields?.series?.fieldId,
  )

  if (!series) return null

  const columns = dataset.source.columns.filter(
    (column) =>
      column.id !== fields?.x?.fieldId &&
      (column.logicalType === 'decimal' || column.logicalType === 'integer'),
  )

  const ids = columns.map((column) => column.id)

  const rows = excludeFlagged
    ? filterRowsByFlags(dataset.rows, dataset.flags ?? [], ids)
    : dataset.rows

  return {
    series,
    columns,
    rows: summariseBySeries(rows, series.id, ids),
    excluded: dataset.rows.length - rows.length,
  }
}

type SummaryColumn = SeriesSummary['columns'][number]

export function measuredHeader(column: SummaryColumn): string {
  const unit = z.string().safeParse(column.unit).data

  return t('projects.resultsWorkspace.minMax', {
    column: unit ? `${column.label} (${unit})` : column.label,
  })
}
