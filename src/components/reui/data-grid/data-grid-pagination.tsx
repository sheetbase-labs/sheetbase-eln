'use client'

'use no memo'

import type { JSX, ReactNode } from 'react'
import { useDataGrid } from '#/components/reui/data-grid/data-grid'

import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Skeleton } from '#/components/ui/skeleton'
import { Icon } from '#/components/icons'

interface DataGridPaginationProps {
  sizes?: number[]
  sizesInfo?: string
  sizesLabel?: string
  sizesDescription?: string
  sizesSkeleton?: ReactNode
  more?: boolean

  moreLimit?: number
  info?: string
  infoSkeleton?: ReactNode
  className?: string
  rowsPerPageLabel?: string
  previousPageLabel?: string
  nextPageLabel?: string
  ellipsisText?: string
}

type DataGridPaginationItem =
  | { type: 'page'; index: number }
  | { type: 'ellipsis'; direction: 'previous'; target: number }
  | { type: 'ellipsis'; direction: 'next'; target: number }

function getDataGridPaginationItems(
  pageIndex: number,
  pageCount: number,
  limit: number,
): DataGridPaginationItem[] {
  const sibling = Math.max(0, Math.floor(((Math.floor(limit) || 3) - 3) / 2))
  const pages = sibling * 2 + 3

  if (pageCount <= pages + 2) {
    return Array.from({ length: pageCount }, (_, index) => ({
      type: 'page' as const,
      index,
    }))
  }

  if (pageIndex <= sibling + 2) {
    return [
      ...Array.from({ length: pages }, (_, index) => ({
        type: 'page' as const,
        index,
      })),
      { type: 'ellipsis', direction: 'next', target: pages },
      { type: 'page', index: pageCount - 1 },
    ]
  }

  if (pageIndex >= pageCount - sibling - 3) {
    return [
      { type: 'page', index: 0 },
      {
        type: 'ellipsis',
        direction: 'previous',
        target: pageCount - pages - 1,
      },
      ...Array.from({ length: pages }, (_, offset) => ({
        type: 'page' as const,
        index: pageCount - pages + offset,
      })),
    ]
  }

  return [
    { type: 'page', index: 0 },
    {
      type: 'ellipsis',
      direction: 'previous',
      target: pageIndex - sibling - 1,
    },
    ...Array.from({ length: sibling * 2 + 1 }, (_, offset) => ({
      type: 'page' as const,
      index: pageIndex - sibling + offset,
    })),
    { type: 'ellipsis', direction: 'next', target: pageIndex + sibling + 1 },
    { type: 'page', index: pageCount - 1 },
  ]
}

const PAGE_BUTTON_WIDTH_CLASS = 'min-w-7'

function DataGridPagination(props: DataGridPaginationProps): JSX.Element {
  const { i18n, table, recordCount, isLoading } = useDataGrid()

  const {
    sizes = [5, 10, 25, 50, 100],
    sizesSkeleton = <Skeleton className="h-8 w-44" />,
    moreLimit = 5,
    info,
    infoSkeleton = <Skeleton className="h-8 w-60" />,
    className,
    rowsPerPageLabel = i18n.labels.rowsPerPage,
    previousPageLabel = i18n.labels.previousPage,
    nextPageLabel = i18n.labels.nextPage,
    ellipsisText = i18n.labels.paginationEllipsis,
  } = props

  const btnBaseClasses = 'p-0 text-body'
  const btnArrowClasses = btnBaseClasses + ' rtl:transform rtl:rotate-180'
  const pageIndex = table.state.pagination.pageIndex
  const pageSize = table.state.pagination.pageSize
  const from = recordCount === 0 ? 0 : pageIndex * pageSize + 1
  const to = Math.min((pageIndex + 1) * pageSize, recordCount)
  const pageCount = table.getPageCount()

  const paginationInfo = info
    ? info
        .replaceAll('{from}', from.toString())
        .replaceAll('{to}', to.toString())
        .replaceAll('{count}', recordCount.toString())
    : i18n.labels.paginationInfo({ from, to, count: recordCount })

  const paginationItems = getDataGridPaginationItems(
    pageIndex,
    pageCount,
    moreLimit,
  )

  return (
    <div
      data-slot="data-grid-pagination"
      className={cn(
        'flex grow flex-col flex-wrap items-center justify-between gap-2.5 py-2.5 sm:flex-row sm:py-0',
        className,
      )}
    >
      <div className="order-2 flex flex-wrap items-center gap-x-2.5 pb-2.5 sm:order-1 sm:pb-0">
        {isLoading ? (
          sizesSkeleton
        ) : (
          <>
            <div className="text-fg-muted text-body">{rowsPerPageLabel}</div>
            {/* Sheetbase has no v3 select: the app's own convention for a
                small control like this is a native select in the input's
                style, which keeps keyboard and screen-reader behaviour for
                free (see `src/components/inventory/list.tsx`). The item
                ships a Radix select here; that kit is not extended
                (ADR-0055 decision 1), so this is the one control the copy
                re-points rather than restyles. */}
            <select
              aria-label={rowsPerPageLabel}
              value={`${pageSize}`}
              onChange={(event) => {
                const newPageSize = Number(event.target.value)
                table.setPageSize(newPageSize)
              }}
              className="h-[26px] w-fit min-w-16 cursor-pointer rounded-md border border-border bg-surface px-1.5 text-label text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus"
            >
              {sizes.map((size: number) => (
                <option key={size} value={`${size}`}>
                  {size}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      <div className="order-1 flex flex-col items-center justify-center gap-2.5 pt-2.5 sm:order-2 sm:flex-row sm:justify-end sm:pt-0">
        {isLoading ? (
          infoSkeleton
        ) : (
          <>
            <div className="text-fg-muted order-2 text-body text-nowrap sm:order-1">
              {paginationInfo}
            </div>
            {pageCount > 1 && (
              <div className="order-1 flex flex-wrap items-center justify-center gap-1 sm:flex-nowrap">
                <Button
                  size="icon"
                  variant="quiet"
                  className={btnArrowClasses}
                  onClick={() => table.previousPage()}
                  disabled={!table.getCanPreviousPage()}
                >
                  <span className="sr-only">{previousPageLabel}</span>
                  <Icon name="chevronLeft" className="size-4" />
                </Button>

                {paginationItems.map((item) =>
                  item.type === 'page' ? (
                    <Button
                      key={`page-${item.index}`}
                      size="sm"
                      variant="quiet"
                      aria-label={i18n.labels.goToPage(item.index + 1)}
                      aria-current={
                        pageIndex === item.index ? 'page' : undefined
                      }
                      className={cn(
                        PAGE_BUTTON_WIDTH_CLASS,
                        'px-1.5 text-body',
                        'text-fg-muted',
                        {
                          'bg-surface-hover text-fg': pageIndex === item.index,
                        },
                      )}
                      onClick={() => {
                        if (pageIndex !== item.index) {
                          table.setPageIndex(item.index)
                        }
                      }}
                    >
                      {item.index + 1}
                    </Button>
                  ) : (
                    <Button
                      key={`ellipsis-${item.direction}`}
                      size="icon"
                      className={btnBaseClasses}
                      variant="quiet"
                      aria-label={i18n.labels.goToPage(item.target + 1)}
                      onClick={() => table.setPageIndex(item.target)}
                    >
                      {ellipsisText}
                    </Button>
                  ),
                )}

                <Button
                  size="icon"
                  variant="quiet"
                  className={btnArrowClasses}
                  onClick={() => table.nextPage()}
                  disabled={!table.getCanNextPage()}
                >
                  <span className="sr-only">{nextPageLabel}</span>
                  <Icon name="chevronRight" className="size-4" />
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export { DataGridPagination, type DataGridPaginationProps }
