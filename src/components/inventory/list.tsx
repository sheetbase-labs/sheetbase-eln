import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Icon } from '#/components/icons'
import { Input } from '#/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '#/components/ui/popover'
import {
  DEFAULT_PHONE_TABS_WIDTH,
  PhoneTabsWidth,
} from '#/components/ui/phone-tabs'
import { usePhone } from '#/lib/use-phone'
import { Skeleton } from '#/components/ui/skeleton'
import { SEARCH_SETTLE_MS, useSettledValue } from '#/lib/settled-value'
import { cn } from '#/lib/utils'
import { Toolbar, ToolbarDivider, ToolbarSpacer } from '#/components/ui/toolbar'
import {
  ListFilterButton,
  ListFilterChips,
  useFilterPopover,
} from './list-filter'
import type { ListFilter } from './list-filter'
import { ListQuickFilters, useQuickPills } from './list-quick-filters'
import type { QuickPill } from './list-quick-filters'
import { ToolbarTight, useQuickFilterRoom } from './quick-filter-room'
import { ArrangeMenus, SortMenu } from './list-arrange'
import type { ListArrange } from './list-arrange'
import type { RowData } from '@tanstack/react-table'
import { t } from '#/copy'
import type { JSONType } from 'zod'

export { hiddenCount, nameSorts, sortByName } from './list-data'

export type { NameSort } from './list-data'

export function ReadOnlyNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 max-w-[320px] text-label text-fg-muted">{children}</p>
  )
}

export const PHONE_SCROLL_ROW =
  'contents max-md:-mx-4 max-md:flex max-md:min-w-0 max-md:basis-[calc(100%+2rem)] max-md:items-center max-md:gap-1 max-md:overflow-x-auto max-md:px-4 max-md:[scrollbar-width:none] max-md:[&>*]:shrink-0'

export const PHONE_FOLD_ACTIONS =
  'max-md:flex-nowrap max-md:[&_[data-slot=button]:not([data-variant=primary]):not([data-main]):not([data-size^=icon])]:hidden'

const SECONDARY_ACTION =
  '[data-slot=button]:not([data-variant=primary]):not([data-main]):not([data-size^=icon])'

export function ListHeader({
  title,
  subtitle,
  actions,
  tabs,
}: {
  title: string

  subtitle?: React.ReactNode

  actions?: React.ReactNode
  tabs?: React.ReactNode
}) {
  const phone = usePhone()

  return (
    <header
      data-list-header
      className={cn(
        'flex flex-col gap-0.5 border-b border-border bg-surface px-4 pt-2 md:gap-1 md:px-6 md:pt-2',
        // On a wide screen the actions share the tab row, right aligned, so
        // the page does not start with a band of white space. A header with
        // neither tabs nor actions has nothing to show there at all.
        'md:flex md:flex-row md:flex-wrap md:items-center md:gap-x-3 md:gap-y-0',
        !tabs && !actions && 'md:h-0 md:overflow-hidden md:border-0 md:p-0',
        !tabs && actions && 'md:pb-2',
      )}
    >
      <div className="flex min-h-7 flex-wrap items-center gap-2 max-md:min-h-9 max-md:flex-nowrap md:contents">
        <h1 className="text-title max-md:min-w-0 max-md:truncate max-md:text-section md:sr-only">
          {title}
        </h1>
        {subtitle ? (
          <span className="text-body text-fg-muted max-md:hidden">
            {subtitle}
          </span>
        ) : null}
        <span className="flex-1 md:hidden" />
        {actions ? (
          <div
            data-list-actions
            className={cn(
              'flex shrink-0 flex-wrap items-center gap-2 max-md:flex-nowrap md:order-3 md:ml-auto md:pb-1',

              'max-md:has-[>p]:basis-full max-md:has-[>p]:shrink',
              'max-md:[&_[data-slot=button]:not([data-variant=primary]):not([data-main]):not([data-size^=icon])]:hidden',
            )}
          >
            {actions}
          </div>
        ) : null}
        {actions && phone ? <MoreListActions>{actions}</MoreListActions> : null}
      </div>
      <PhoneTabsWidth value={DEFAULT_PHONE_TABS_WIDTH}>
        {tabs ? (
          <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:order-1 md:mx-0 md:flex-[1_0_auto] md:px-0">
            {tabs}
          </div>
        ) : (
          <div className="h-3 md:hidden" />
        )}
      </PhoneTabsWidth>
      {tabs || actions ? (
        <div
          data-list-toolbar-slot
          className="flex items-center gap-1 empty:hidden max-md:hidden md:order-2 md:pb-1 has-[[data-own-line]]:order-4 has-[[data-own-line]]:basis-full"
        />
      ) : null}
    </header>
  )
}

/** Buttons that share a menu read as its items: full width, no outline. */
export const ACTION_STACK =
  'flex flex-col [&_[data-slot=button]]:w-full [&_[data-slot=button]]:justify-start [&_[data-slot=button]]:border-transparent [&_[data-slot=button]]:bg-transparent [&_[data-slot=button]]:text-fg [&_[data-slot=button]:hover]:bg-surface-hover [&_:is(span,div):has([data-slot=button])]:flex [&_:is(span,div):has([data-slot=button])]:flex-col [&_:is(span,div):has([data-slot=button])]:items-stretch'

export function MoreListActions({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(0)

  const [root, setRoot] = useState<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    if (!root) return

    // A page that brings its own "..." menu holds its secondary actions
    // there, so a second menu beside it would only repeat it.
    const measure = () =>
      setCount(
        root.querySelector('[data-list-menu]')
          ? 0
          : [...root.querySelectorAll<HTMLElement>(SECONDARY_ACTION)].filter(
              (el) => getComputedStyle(el).display !== 'none',
            ).length,
      )

    measure()
    const watch = new MutationObserver(measure)

    watch.observe(root, { childList: true, subtree: true, attributes: true })

    const pick = (event: Event) => {
      if (
        event.target instanceof Element &&
        event.target.closest(SECONDARY_ACTION)
      )
        setOpen(false)
    }

    root.addEventListener('click', pick, { capture: true })

    return () => {
      watch.disconnect()
      root.removeEventListener('click', pick, { capture: true })
    }
  }, [root])

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            size="icon"
            variant="secondary"
            icon="more"
            aria-label={t('common.actions.more')}
            data-list-more
            className={cn(count === 0 && 'hidden')}
          />
        }
      />
      <PopoverContent
        keepMounted
        align="end"
        className="min-w-[200px] p-1"
        aria-label={t('common.actions.more')}
      >
        <div
          ref={setRoot}
          className={cn(
            ACTION_STACK,
            '[&_[data-variant=primary]]:hidden [&_[data-main]]:hidden [&_[data-size^=icon]]:hidden [&_p]:hidden',
          )}
        >
          {children}
        </div>
      </PopoverContent>
    </Popover>
  )
}

export type ViewOptions = {
  sorts?: string[]
  sort?: string
  onSort?: (s: string) => void
  showSortValue?: boolean

  groupLabel?: string | false
  filters?: string[]
  onFilter?: (filter: string) => void
  fields?: string[]
  hiddenFields?: string[]
  onToggleField?: (field: string) => void
}

export function ViewControls({
  sorts,
  sort,
  onSort,
  showSortValue = true,
  filters,
  onFilter,
}: ViewOptions) {
  const [localSort, setLocalSort] = useState(sort ?? sorts?.[0])
  const cur = sort ?? localSort

  const pick = (s: string | undefined) => {
    if (!s) return
    setLocalSort(s)
    onSort?.(s)
  }

  return (
    <>
      {filters?.length && onFilter ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button size="sm" variant="quiet" className="max-md:hidden" />
            }
          >
            {t('common.actions.filter')}
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-[220px]">
            {filters.map((f) => (
              <DropdownMenuItem
                key={f}
                className="pl-[30px]"
                onClick={() => onFilter(f)}
              >
                {f}…
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {sorts?.length && onSort ? (
        <SortMenu
          options={sorts.map((k) => ({ value: k, label: k }))}
          value={showSortValue ? cur : undefined}
          onChange={pick}
        />
      ) : null}
    </>
  )
}

export function FieldsButton({
  fields,
  hidden = [],
  onToggle,
}: {
  fields: string[]
  hidden?: string[]
  onToggle: (field: string) => void
}) {
  const hiddenSet = new Set(hidden)

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button size="sm" variant="quiet" className="max-lg:hidden" />}
      >
        {t('library.inventory.list.fields')}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[200px]">
        {fields.map((f) => (
          <DropdownMenuItem
            key={f}
            closeOnClick={false}
            icon={hiddenSet.has(f) ? undefined : 'check'}
            className={hiddenSet.has(f) ? 'pl-[30px]' : ''}
            onClick={() => onToggle(f)}
          >
            {f}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function toolbarLead(
  layout: React.ReactNode,
  arranged: React.ReactNode,
  own: React.ReactNode,
): React.ReactNode {
  if (!layout && !arranged && !own) return null

  return (
    <>
      {layout}
      {arranged}
      {own}
    </>
  )
}

/**
 * On a wide screen the toolbar shares the header's row with the tabs, so the
 * first record starts one row higher on every list. Without a header row to
 * join (no tabs, no actions) it keeps its own row.
 */
function useToolbarSlot() {
  const phone = usePhone()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [slot, setSlot] = useState<HTMLElement | null>(null)

  // Checked after every render: the header's tabs can arrive after the
  // toolbar (they wait for the lists they filter), and its slot with them.
  // Setting the same element again changes nothing, so this does not loop.
  useLayoutEffect(() => {
    setSlot(
      phone
        ? null
        : (anchor?.parentElement?.querySelector<HTMLElement>(
            '[data-list-header] [data-list-toolbar-slot]',
          ) ?? null),
    )
  })

  return { setAnchor, slot }
}

function ToolbarSearch({
  slot,
  label,
  placeholder,
  query,
  onChange,
}: {
  slot: boolean
  label: string
  placeholder: string
  query: string
  onChange: (value: string) => void
}) {
  const form = useRef<HTMLFormElement>(null)
  const [short, setShort] = useState(false)

  // A placeholder that would be cut gives way to a plain "Search".
  useLayoutEffect(() => {
    const el = form.current

    if (!el) return

    const measure = () =>
      setShort(
        el.clientWidth > 0 && el.clientWidth < placeholder.length * 7.2 + 44,
      )

    measure()

    const resize = new ResizeObserver(measure)

    resize.observe(el)

    return () => resize.disconnect()
  }, [placeholder])

  return (
    <form
      ref={form}
      role="search"
      className={cn(
        'relative min-w-0 flex-1 max-md:min-w-[5.5rem]',
        slot
          ? 'md:w-[176px] md:min-w-[8rem] md:flex-[0_1_auto]'
          : 'md:w-[280px] md:flex-none',
      )}
      onSubmit={(e) => e.preventDefault()}
    >
      <label>
        <span className="sr-only">{label}</span>
        <Icon
          name="search"
          size={14}
          className="pointer-events-none absolute left-[9px] top-[8px] text-fg-muted max-md:top-[11px]"
        />
        <Input
          type="search"
          placeholder={short ? t('common.actions.search') : placeholder}
          value={query}
          className="h-7 pl-7 max-md:h-9 max-md:text-body [&:placeholder-shown::-webkit-search-cancel-button]:hidden"
          onChange={(e) => onChange(e.target.value)}
        />
      </label>
    </form>
  )
}

function ToolbarTail({
  views,
  filter,
  popover,
  folded,
  right,
}: {
  views?: ViewOptions
  filter?: ListFilter
  popover: ReturnType<typeof useFilterPopover>
  folded: readonly QuickPill[]
  right?: React.ReactNode
}) {
  const fields = views?.fields
  const onToggle = views?.onToggleField

  return (
    <>
      {fields?.length && onToggle ? (
        <FieldsButton
          fields={fields}
          hidden={views.hiddenFields}
          onToggle={onToggle}
        />
      ) : null}
      {filter ? (
        <ListFilterButton filter={filter} popover={popover} folded={folded} />
      ) : null}
      {right}
    </>
  )
}

/** Where the quick filters sit, and what tells the header about the line. */
function QuickFilterSlot({
  ref,
  own,
  pills,
  filter,
  popover,
}: {
  ref: React.Ref<HTMLDivElement>
  own: boolean
  pills: readonly QuickPill[]
  filter?: ListFilter
  popover: ReturnType<typeof useFilterPopover>
}) {
  return (
    <div ref={ref} data-own-line={own || undefined} className="contents">
      {filter ? (
        <ListQuickFilters pills={pills} filter={filter} popover={popover} />
      ) : null}
    </div>
  )
}

export function ListToolbar<T extends RowData>({
  q,
  onSearch,
  placeholder,
  label,
  children,
  right,
  views,
  filter,
  arrange,
  layout,
}: {
  layout?: React.ReactNode

  arrange?: ListArrange<T>

  filter?: ListFilter
  q?: string
  onSearch: (q: string) => void
  placeholder: string
  label: string
  children?: React.ReactNode
  right?: React.ReactNode
  views?: ViewOptions
}) {
  const lead = toolbarLead(
    layout,
    arrange ? <ArrangeMenus arrange={arrange} /> : null,
    views ? <ViewControls {...views} /> : children,
  )

  const popover = useFilterPopover()
  const fields = views?.fields
  const onToggleField = views?.onToggleField
  const trailing = Boolean((fields?.length && onToggleField) || filter || right)

  const { value: query, setValue: search } = useSettledValue(
    q ?? '',
    SEARCH_SETTLE_MS,
    onSearch,
  )

  const { setAnchor, slot } = useToolbarSlot()
  const phone = usePhone()
  const pills = useQuickPills(filter)

  const { setPills, count, tight, own } = useQuickFilterRoom(
    pills.map(({ field, chosen }) => `${field.label} ${chosen ?? ''}`),
    !phone,
  )

  const shown = pills.slice(0, count)

  const controls = (
    <ToolbarTight value={tight}>
      <ToolbarSearch
        slot={Boolean(slot)}
        label={label}
        placeholder={placeholder}
        query={query}
        onChange={search}
      />
      {/* Every list reads the same way: search first, in line with the first
          column, then the view controls beside Filter. */}
      {slot ? null : <ToolbarSpacer />}
      {lead ? <PhoneToolbarRow>{lead}</PhoneToolbarRow> : null}
      {lead && trailing ? <ToolbarDivider /> : null}
      <QuickFilterSlot
        ref={setPills}
        own={own}
        pills={shown}
        filter={phone ? undefined : filter}
        popover={popover}
      />
      <ToolbarTail
        views={views}
        filter={filter}
        popover={popover}
        folded={pills.slice(count)}
        right={right}
      />
    </ToolbarTight>
  )

  return (
    <>
      <span ref={setAnchor} hidden />
      {slot ? createPortal(controls, slot) : <Toolbar>{controls}</Toolbar>}
      {filter ? (
        <ListFilterChips
          filter={filter}
          popover={popover}
          said={shown.map((pill) => pill.field.id)}
        />
      ) : null}
    </>
  )
}

function PhoneToolbarRow({ children }: { children: React.ReactNode }) {
  const row = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)

  useLayoutEffect(() => {
    const el = row.current

    if (!el) return

    const measure = () =>
      setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1)

    measure()

    const resize =
      'ResizeObserver' in globalThis ? new ResizeObserver(measure) : null

    resize?.observe(el)
    el.addEventListener('scroll', measure, { passive: true })

    return () => {
      resize?.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [])

  return (
    <div
      ref={row}
      className={cn(
        'contents max-md:flex max-md:min-w-0 max-md:flex-[0_1_auto] max-md:items-center max-md:gap-0.5 max-md:overflow-x-auto max-md:[scrollbar-width:none] max-md:[&>*]:shrink-0',
        more &&
          'max-md:[mask-image:linear-gradient(to_right,#000_calc(100%-24px),transparent)]',
      )}
    >
      {children}
    </div>
  )
}

export function ListFooter({
  hidden = 0,
  onShowAll,
  children,
}: {
  hidden?: number

  onShowAll?: () => void

  children?: React.ReactNode
}) {
  if (hidden <= 0 && !children) return null

  return (
    <div
      data-slot="table-footer"
      className="flex h-8 shrink-0 items-center gap-4 border-t border-border px-4 text-label text-fg-muted max-md:hidden md:px-6"
    >
      <HiddenByFilter hidden={hidden} onShowAll={onShowAll} />
      {children}
    </div>
  )
}

export function HiddenByFilter({
  hidden,
  onShowAll,
}: {
  hidden: number
  onShowAll?: () => void
}) {
  if (hidden <= 0) return null

  return (
    <span className="num flex items-center gap-1">
      {t('common.list.hiddenByFilter', { count: hidden })}
      <span aria-hidden>·</span>
      <ShowAllButton onShowAll={onShowAll} />
    </span>
  )
}

function ShowAllButton({ onShowAll }: { onShowAll?: () => void }) {
  const navigate = useNavigate()

  const clear = () =>
    void navigate({
      to: '.',
      // SAFETY: Every list keeps its search in `q` and its filter in `filter`; the updater drops only those and keeps the page's other keys.

      search: ((prev: Record<string, JSONType | undefined>) => ({
        ...prev,
        q: undefined,
        filter: undefined,
      })) as never,
      replace: true,
    })

  return (
    <button
      type="button"
      className="text-fg underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus"
      onClick={onShowAll ?? clear}
    >
      {t('common.list.showAll')}
    </button>
  )
}

export function ListSkeleton({
  title,
  cols = 6,
  inspector = true,
}: {
  title: string
  cols?: number
  inspector?: boolean
}) {
  return (
    <div className="flex min-w-0 flex-1" aria-busy="true">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListHeader
          title={title}
          tabs={
            <div className="flex h-9 items-center gap-5">
              {[
                { id: 'identifier', width: 80 },
                { id: 'type', width: 50 },
                { id: 'name', width: 140 },
                { id: 'status', width: 80 },
              ].map(({ id, width }) => (
                <Skeleton key={id} className="h-3" style={{ width }} />
              ))}
            </div>
          }
        />
        <div className="flex h-[43px] items-center border-b border-border px-6">
          <Skeleton className="h-[26px] w-[260px]" />
        </div>
        <div className="flex flex-col">
          {Array.from({ length: 10 }, (_, i) => (
            <div
              key={i}
              className="flex h-[33px] items-center gap-6 border-b border-border-subtle px-6"
            >
              {Array.from({ length: cols }, (_column, j) => (
                <Skeleton
                  key={j}
                  className="h-3"
                  style={{ width: j === 1 ? 200 : 70 }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      {inspector ? (
        <div className="w-inspector shrink-0 border-l border-border bg-surface p-4">
          <Skeleton className="mb-2 h-3 w-24" />
          <Skeleton className="h-5 w-48" />
        </div>
      ) : null}
    </div>
  )
}

export type MobileItem = {
  key: string
  title: React.ReactNode
  id?: string
  sub?: React.ReactNode
  status?: React.ReactNode
  link?: LinkProps
  onSelect?: () => void
  selected?: boolean
}

/** The one phone row: every list on a phone looks like this. */
export const PHONE_ROW_CLASS =
  'flex min-h-[52px] w-full cursor-pointer flex-col justify-center gap-0.5 border-0 border-b border-border-subtle bg-transparent px-4 py-1.5 text-left text-body text-fg no-underline hover:bg-row-hover hover:text-fg hover:no-underline active:bg-nav-selected [&_a]:no-underline! [&_a]:decoration-transparent!'

export function MobileList({
  items,
  label,
}: {
  items: MobileItem[]
  label: string
}) {
  return (
    <ul aria-label={label} className="m-0 list-none p-0 md:hidden">
      {items.map((it) => {
        const inner = (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium">
                {it.title}
              </span>
              {it.status ? (
                <span className="shrink-0 text-label">{it.status}</span>
              ) : null}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 text-label text-fg-muted">
              {it.id ? <span className="mono shrink-0">{it.id}</span> : null}
              {it.id && it.sub ? <span aria-hidden>·</span> : null}
              {it.sub ? (
                <span className="min-w-0 truncate">{it.sub}</span>
              ) : null}
            </span>
          </>
        )

        return (
          <li key={it.key}>
            {it.link ? (
              <Link {...it.link} className={PHONE_ROW_CLASS}>
                {inner}
              </Link>
            ) : (
              <button
                type="button"
                onClick={it.onSelect}
                aria-pressed={it.selected}
                className={cn(PHONE_ROW_CLASS, it.selected && 'bg-selection')}
              >
                {inner}
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}

export const stickyHead =
  'max-xl:sticky max-xl:left-0 max-xl:z-[1] max-xl:shadow-[1px_0_0_var(--border-subtle)]'

export const stickyCell =
  'max-xl:sticky max-xl:left-0 max-xl:z-[1] max-xl:bg-surface max-xl:shadow-[1px_0_0_var(--border-subtle)]'
