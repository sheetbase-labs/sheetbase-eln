import type { Ref } from 'react'
import { useQueries } from '@tanstack/react-query'
import { z } from 'zod'
import type { FieldOption } from '@sheetbase-labs/sheetbase-shared'

import { FilterMenu } from '#/components/ui/filter-menu'
import { pillRule, quickFields, withPill } from '#/lib/quick-filter'
import type { ChoiceField } from '#/lib/quick-filter'
import { t } from '#/copy'
import type { FilterPopover, ListFilter } from './list-filter'

/** Projects and people load this many at first; the rest are in Filter. */
const FIRST_PAGE = 20

// "Status" means other choices on another list, and a list's own choices grow
// as its rows arrive, so choices are kept per loader and not per field name.
const loaderIds = new WeakMap<ChoiceField['loadOptions'], number>()
let lastLoaderId = 0

function loaderId(load: ChoiceField['loadOptions']): number {
  const known = loaderIds.get(load)

  if (known !== undefined) return known
  lastLoaderId += 1
  loaderIds.set(load, lastLoaderId)

  return lastLoaderId
}

async function choicesOf(
  field: ChoiceField,
  chosen: string | undefined,
): Promise<readonly FieldOption[]> {
  const first = await field.loadOptions('')

  if (!chosen || first.some((option) => option.value === chosen)) return first
  // A project past the first page still needs its name on the pill.

  const found = (await field.loadOptions(chosen)).find(
    (option) => option.value === chosen,
  )

  // A saved filter can hold a choice the list no longer offers. It still
  // narrows the list, so the pill has to say so.
  return [found ?? { value: chosen, label: chosen }, ...first]
}

export interface QuickPill {
  field: ChoiceField
  chosen?: string
  options: readonly FieldOption[]
}

/** The everyday fields (status, project, owner) this list can narrow by. */
export function useQuickPills(filter: ListFilter | undefined): QuickPill[] {
  const pills = quickFields(filter?.fields ?? []).map((field) => {
    const value = pillRule(filter?.tree, field.id)?.value

    return { field, chosen: z.string().safeParse(value).data }
  })

  const loaded = useQueries({
    queries: pills.map(({ field, chosen }) => ({
      queryKey: ['quick-filter', field.id, loaderId(field.loadOptions), chosen],
      queryFn: () => choicesOf(field, chosen),
      staleTime: 60_000,
    })),
  })

  // One choice narrows nothing, so its menu is left out.
  return pills.flatMap((pill, index) => {
    const options = loaded.at(index)?.data

    return options && options.length < 2 && !pill.chosen
      ? []
      : [{ ...pill, options: options ?? [] }]
  })
}

/**
 * One menu per everyday field. A pick is an ordinary filter rule, so it
 * counts in the Filter button and can be edited there.
 */
export function ListQuickFilters({
  pills,
  filter,
  popover,
  ref,
}: {
  pills: readonly QuickPill[]
  filter: ListFilter
  popover: FilterPopover
  ref?: Ref<HTMLDivElement>
}) {
  return (
    <div
      ref={ref}
      role="group"
      aria-label={t('library.listFilter.quickLabel')}
      className="flex shrink-0 items-center gap-1 empty:hidden"
    >
      {pills.map(({ field, chosen, options }) => (
        <FilterMenu
          key={field.id}
          label={field.label}
          text={field.label}
          anyLabel={t('library.listFilter.anyValue')}
          value={chosen}
          options={options.map(({ value, label }) => ({
            value: String(value),
            label,
          }))}
          onChange={(value) =>
            filter.onChange(withPill(filter.tree, field.id, value))
          }
          more={
            options.length >= FIRST_PAGE
              ? {
                  label: t('library.listFilter.moreInFilter'),
                  onSelect: () => popover.setOpen(true),
                }
              : undefined
          }
        />
      ))}
    </div>
  )
}
