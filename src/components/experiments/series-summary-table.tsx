import { useMemo } from 'react'
import { z } from 'zod'

import {
  RegistryGrid,
  rightAligned,
} from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { TableBox } from '#/components/ui/table'
import { t } from '#/copy'

import type { SeriesSummary, SeriesSummaryRow } from './results-summary'

type SummaryColumn = SeriesSummary['columns'][number]

export function measuredHeader(column: SummaryColumn): string {
  const unit = z.string().safeParse(column.unit).data

  return t('projects.resultsWorkspace.minMax', {
    column: unit ? `${column.label} (${unit})` : column.label,
  })
}

export function SeriesSummaryTable({
  summary,
  label,
}: {
  summary: SeriesSummary
  label: string
}) {
  const columns = useMemo<RegistryColumn<SeriesSummaryRow>[]>(
    () => [
      {
        id: 'series',
        header: summary.series.label,
        accessorFn: (row) => row.series,
        cell: ({ row }) => (
          <span className="font-medium">{row.original.series}</span>
        ),
      },
      {
        id: 'rows',
        header: t('projects.resultsWorkspace.rows'),
        accessorFn: (row) => row.rows,
        ...rightAligned<SeriesSummaryRow>(),
      },
      ...summary.columns.map((column): RegistryColumn<SeriesSummaryRow> => ({
        id: `range:${column.id}`,
        header: measuredHeader(column),
        accessorFn: (row) => row.ranges[column.id],
      })),
    ],
    [summary],
  )

  return (
    <TableBox>
      <RegistryGrid
        label={label}
        rows={summary.rows}
        columns={columns}
        getRowId={(row) => row.series}
        selectable={false}
      />
    </TableBox>
  )
}
