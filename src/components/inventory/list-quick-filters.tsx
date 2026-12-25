import { useQueries } from '@tanstack/react-query'
import {
  andCondition,
  emptyCondition,
  emptyRoot,
} from '@sheetbase-labs/sheetbase-shared'
import type {
  ConditionNode,
  FieldOption,
  GroupNode,
} from '@sheetbase-labs/sheetbase-shared'

import { Button } from '#/components/ui/button'
import { Icon } from '#/components/icons'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { activeFilter } from '#/lib/list-filter'
import { t } from '#/copy'
import type { ListFilter } from './list-filter'

/** The most pills shown: the few filters people reach for every day. */
const MAX_PILLS = 3

function conditionFor(
  tree: GroupNode | undefined,
  field: string,
): ConditionNode | undefined {
  return tree?.children.find(
    (child): child is ConditionNode =>
      child.type === 'condition' && child.field === field,
  )
}

/**
 * One pill per choice field (status, owner...), each a short menu of its
 * values. A pick is an ordinary filter rule, so it shows in the Filter button
 * and its chips and can be edited there.
 */
export function ListQuickFilters({ filter }: { filter: ListFilter }) {
  const choice = filter.fields
    .filter((field) => field.loadOptions !== undefined)
    .slice(0, MAX_PILLS)

  const options = useQueries({
    queries: choice.map((field) => ({
      queryKey: ['quick-filter', field.id],
      queryFn: async (): Promise<readonly FieldOption[]> =>
        (await field.loadOptions?.('')) ?? [],
      staleTime: 60_000,
    })),
  })

  if (choice.length === 0) return null

  const pick = (field: string, value: string | undefined) => {
    const tree = filter.tree ?? emptyRoot()

    const without: GroupNode = {
      ...tree,
      children: tree.children.filter(
        (child) => !(child.type === 'condition' && child.field === field),
      ),
    }

    const next = value
      ? andCondition(without, {
          ...emptyCondition(field),
          operator: 'eq',
          value,
        })
      : without

    filter.onChange(activeFilter(next))
  }

  return (
    <div
      role="group"
      aria-label={t('library.listFilter.quickLabel')}
      className="flex flex-wrap items-center gap-1.5 px-6 pb-2 max-md:hidden"
    >
      {choice.map((field, index) => {
        const current = conditionFor(filter.tree, field.id)
        const values = options.at(index)?.data ?? []

        const chosen = values.find((option) => option.value === current?.value)

        return (
          <DropdownMenu key={field.id}>
            <DropdownMenuTrigger
              render={
                <Button
                  size="sm"
                  variant={current ? 'secondary' : 'quiet'}
                  className="h-6 gap-1 rounded-full px-2.5 text-label"
                />
              }
            >
              {field.label}
              {chosen ? (
                <span className="font-medium">: {chosen.label}</span>
              ) : null}
              <Icon name="chevronDown" size={12} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-40">
              {current ? (
                <DropdownMenuItem onClick={() => pick(field.id, undefined)}>
                  {t('library.listFilter.anyValue', { field: field.label })}
                </DropdownMenuItem>
              ) : null}
              {values.map((option) => (
                <DropdownMenuItem
                  key={option.value}
                  onClick={() => pick(field.id, option.value)}
                >
                  {option.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )
      })}
    </div>
  )
}
