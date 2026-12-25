import { lazy, Suspense, useMemo, useState } from 'react'
import { emptyCondition, emptyRoot } from '@sheetbase-labs/sheetbase-shared'
import type {
  GroupNode,
  SheetbaseField,
} from '@sheetbase-labs/sheetbase-shared'

import { Button } from '#/components/ui/button'
import { Icon } from '#/components/icons'
import { cn } from '#/lib/utils'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import { t } from '#/copy'
import { countConditions, withoutNode } from '#/lib/search-filter'
import { activeFilter } from '#/lib/list-filter'
import { withoutPills } from '#/lib/quick-filter'
import { ListQuickFilters } from './list-quick-filters'
import type { QuickPill } from './list-quick-filters'
import { Skeleton } from '#/components/ui/skeleton'
import { Toolbar } from '#/components/ui/toolbar'

const FilterBuilder = lazy(() =>
  import('@sheetbase-labs/sheetbase-advanced-search').then((module) => ({
    default: module.FilterBuilder,
  })),
)

const FilterChips = lazy(() =>
  import('@sheetbase-labs/sheetbase-advanced-search').then((module) => ({
    default: module.FilterChips,
  })),
)

export interface ListFilter {
  fields: readonly SheetbaseField[]

  tree: GroupNode | undefined
  onChange: (tree: GroupNode | undefined) => void
}

export function useFilterPopover() {
  const [open, setOpen] = useState(false)
  const [focusId, setFocusId] = useState<string>()

  return {
    open,
    focusId,
    setOpen: (next: boolean) => {
      setOpen(next)

      if (!next) setFocusId(undefined)
    },
    edit: (id: string) => {
      setFocusId(id)
      setOpen(true)
    },
  }
}

export type FilterPopover = ReturnType<typeof useFilterPopover>

export function ListFilterButton({
  filter,
  popover,
  folded,
}: {
  filter: ListFilter
  popover: FilterPopover
  /** The quick filters that had no room on the toolbar. */
  folded: readonly QuickPill[]
}) {
  const count = filter.tree ? countConditions(filter.tree) : 0

  const start = useMemo<GroupNode>(
    () => ({ ...emptyRoot(), children: [emptyCondition()] }),
    [],
  )

  return (
    <Popover open={popover.open} onOpenChange={popover.setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="quiet"
            size="sm"
            className={cn(
              'max-md:size-10 max-md:px-0',
              count ? 'bg-selection hover:bg-selection' : undefined,
            )}
          />
        }
      >
        <Icon name="filter" size={14} />
        <span className="max-md:sr-only">
          {count
            ? t('library.listFilter.addCount', { count })
            : t('library.listFilter.add')}
        </span>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="sheetbase-scope w-[min(560px,calc(100vw-1rem))] p-3"
        aria-label={t('library.listFilter.title')}
      >
        {folded.length > 0 ? (
          <div className="mb-2 -ml-2">
            <ListQuickFilters
              pills={folded}
              filter={filter}
              popover={popover}
            />
          </div>
        ) : null}
        <Suspense fallback={<Skeleton className="h-24 w-full" />}>
          <FilterBuilder
            variant="inline"
            node={filter.tree ?? start}
            fields={filter.fields}
            focusId={popover.focusId}
            onApply={(tree) => {
              filter.onChange(activeFilter(tree))
              popover.setOpen(false)
            }}
            onClear={() => {
              filter.onChange(undefined)
              popover.setOpen(false)
            }}
          />
        </Suspense>
      </PopoverContent>
    </Popover>
  )
}

export function ListFilterChips({
  filter,
  popover,
  said,
}: {
  filter: ListFilter
  popover: FilterPopover
  /** Fields a menu on the toolbar shows already, so no chip repeats them. */
  said: readonly string[]
}) {
  const tree = filter.tree

  const rest = withoutPills(tree, said)

  if (!tree || !rest || countConditions(rest) === 0) return null

  return (
    <div role="group" aria-label={t('library.listFilter.chipsLabel')}>
      <Toolbar className="sheetbase-scope gap-2 max-md:flex-wrap">
        <Suspense fallback={null}>
          <FilterChips
            node={rest}
            fields={filter.fields}
            onRemove={(id) =>
              filter.onChange(activeFilter(withoutNode(tree, id)))
            }
            onEdit={popover.edit}
            onAdd={() => popover.setOpen(true)}
          />
        </Suspense>
      </Toolbar>
    </div>
  )
}
