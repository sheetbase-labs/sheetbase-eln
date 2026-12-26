import { useMemo } from 'react'

import { t } from '#/copy'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { PreviewValue } from '#/components/pipelines/preview-value'
import { usePreviewRecords } from '#/lib/pipelines/preview-records'
import type { PreviewCell, ResultPreview } from '#/lib/pipelines/result-preview'
import { cn } from '#/lib/utils'

function isNumber(value: PreviewCell | undefined): boolean {
  return (
    value !== null &&
    value !== undefined &&
    value !== true &&
    value !== false &&
    String(value).trim() !== '' &&
    Number.isFinite(Number(value))
  )
}

const NONE: readonly string[] = []

/** The first rows at one point of a pipeline, with the columns it added marked. */
export function StepRows({
  preview,
  newColumns = NONE,
}: {
  preview: ResultPreview
  newColumns?: readonly string[]
}) {
  const records = usePreviewRecords(preview.rows)

  const columns = useMemo(() => {
    const added = new Set(newColumns)

    return preview.columns.map((name, index) => {
      const filled = preview.rows
        .map((row) => row[index])
        .filter((value) => value !== null && value !== '')

      return {
        name,
        added: added.has(name),
        align:
          filled.length > 0 && filled.every(isNumber)
            ? ('right' as const)
            : undefined,
      }
    })
  }, [preview, newColumns])

  const rows = useMemo(
    () =>
      preview.rows.map((values, index) => ({ key: `row-${index}`, values })),
    [preview.rows],
  )

  return (
    <Table caption={t('data.stepList.rowsCaption')}>
      <TableHeader>
        <TableRow>
          {columns.map((column) => (
            <TableHead
              key={column.name}
              align={column.align}
              className={cn(
                'sticky top-0 z-[1] first:pl-4',
                column.added && 'text-link',
              )}
            >
              {column.name}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.key}>
            {columns.map((column, index) => (
              <TableCell
                key={column.name}
                align={column.align}
                className={cn(
                  'h-[30px] max-w-[280px] truncate whitespace-nowrap first:pl-4',
                  column.added && 'bg-selection-subtle',
                )}
              >
                <PreviewValue value={row.values[index]} records={records} />
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
