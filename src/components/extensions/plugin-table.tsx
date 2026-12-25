import * as React from 'react'
import { useRouter } from '@tanstack/react-router'
import { isFunction } from '@tanstack/react-table'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { TableBox } from '#/components/ui/table'
import { cn } from '#/lib/utils'
import { ObjectLink } from '#/components/ui/object-link'
import { Status } from '#/components/ui/status'
import { sortFrameRows } from '#/lib/extensions/frame-table'
import type { FrameTable } from '#/lib/extensions/frame-table'
import { t } from '#/copy'

type FrameRow = FrameTable['rows'][number]

export function PluginTable({
  table,
  flush = false,
}: {
  table: FrameTable
  flush?: boolean
}) {
  const router = useRouter()

  const [chosen, setChosen] = React.useState<{
    key: string
    descending: boolean
  } | null>(null)

  const sort = chosen ?? table.sort ?? null

  const rows = React.useMemo(
    () => sortFrameRows(table.rows, sort),
    [table.rows, sort],
  )

  // On a phone the row is named by its words, not by a picture or a number.
  const nameKey = table.columns.find(({ key }) =>
    rows.some((row) => row.cells[key]?.link?.mono === false),
  )?.key

  const columns = React.useMemo<RegistryColumn<FrameRow>[]>(
    () =>
      table.columns.map((column) => ({
        id: column.key,
        header: column.label,
        accessorFn: (row: FrameRow) =>
          row.cells[column.key]?.text ??
          row.cells[column.key]?.status?.label ??
          '',
        meta: {
          ...(column.align === 'right'
            ? { headerClassName: 'text-right', cellClassName: 'text-right' }
            : undefined),
          phone: column.key === nameKey ? 'name' : undefined,
        },
        cell: ({ row }) => {
          const cell = row.original.cells[column.key] ?? {}

          const content = (
            <>
              {cell.svg ? (
                <span
                  className="inline-block h-12 align-middle [&>svg]:h-full [&>svg]:w-auto"
                  dangerouslySetInnerHTML={{ __html: cell.svg }}
                />
              ) : null}
              {cell.image ? (
                <img src={cell.image} alt="" className="h-12 w-auto" />
              ) : null}
              {cell.text !== undefined && !cell.link ? cell.text : null}
              {cell.status ? (
                <Status tone={cell.status.tone}>{cell.status.label}</Status>
              ) : null}
              {cell.link ? (
                <ObjectLink
                  kind={cell.link.kind}
                  id={cell.link.id}
                  mono={cell.link.mono ?? true}
                >
                  {cell.link.label ?? cell.text ?? cell.link.id}
                </ObjectLink>
              ) : null}
            </>
          )

          const shaded =
            cell.shade !== undefined ? (
              <span
                className="-mx-2.5 block px-2.5"
                style={{
                  backgroundColor: `color-mix(in oklab, var(--primary) ${Math.round(cell.shade * 55 + 6)}%, transparent)`,
                }}
              >
                {content}
              </span>
            ) : (
              content
            )

          if (!cell.href) return shaded

          const href = cell.href

          return (
            <a
              href={href}
              className="text-link hover:underline"
              onClick={(event) => {
                if (
                  event.metaKey ||
                  event.ctrlKey ||
                  event.shiftKey ||
                  event.button !== 0
                )
                  return
                event.preventDefault()
                router.history.push(href)
              }}
            >
              {shaded}
            </a>
          )
        },
      })),
    [table.columns, nameKey, router],
  )

  const pictures = rows.some((row) =>
    Object.values(row.cells).some((cell) => cell.svg || cell.image),
  )

  return (
    <TableBox
      className={cn(flush ? 'rounded-none border-x-0 border-b-0' : 'mt-3')}
    >
      {rows.length ? (
        <RegistryGrid
          label={t('plugins.screen.tableCaption')}
          rows={rows}
          columns={columns}
          getRowId={(row) => row.id}
          selectable={false}
          rowHeight={pictures ? 64 : 33}
          sorting={sort ? [{ id: sort.key, desc: sort.descending }] : []}
          onSortingChange={(updater) => {
            const current = sort
              ? [{ id: sort.key, desc: sort.descending }]
              : []

            const next = isFunction(updater) ? updater(current) : updater

            const first = next.at(0)

            if (first) setChosen({ key: first.id, descending: first.desc })
          }}
        />
      ) : (
        <p role="status" className="px-3 py-6 text-center text-fg-muted">
          {table.empty ?? t('plugins.screen.tableEmpty')}
        </p>
      )}
    </TableBox>
  )
}
