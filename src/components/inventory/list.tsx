import { useLayoutEffect, useRef, useState } from 'react'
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
import { PhoneTabsWidth } from '#/components/ui/phone-tabs'
import { usePhone } from '#/lib/use-phone'
import { Skeleton } from '#/components/ui/skeleton'
import { SEARCH_SETTLE_MS, useSettledValue } from '#/lib/settled-value'
import { cn } from '#/lib/utils'
import {
  ListFilterButton,
  ListFilterChips,
  useFilterPopover,
} from './list-filter'
import type { ListFilter } from './list-filter'
import { ArrangeMenus, SortMenu } from './list-arrange'
import type { ListArrange } from './list-arrange'
import type { RowData } from '@tanstack/react-table'
import { t } from '#/copy'

export { hiddenCount, nameSorts, sortByName } from './list-data'

export type { NameSort } from './list-data'

// Pieces shared by the registry lists (samples, materials, protocols, datasets): a header with the title and actions,
// a toolbar with the `q` search box, and a footer that speaks only when a filter hides rows. The rules are in
// `docs/development/lists.md`. The tab strip that used to live here is now
// `#/components/ui/tabs` (`mode="url"`), the one tab component the app has.

/** What a role that cannot add to a list sees in place of the add buttons, so
 * the missing control is explained rather than silently absent. */
export function ReadOnlyNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 max-w-[320px] text-label text-fg-muted">{children}</p>
  )
}

/**
 * Wraps a list's filter controls. On a desktop it is layout-neutral
 * (`display: contents`), so the controls flow in the toolbar as before. On a
 * phone they become one row that scrolls sideways, instead of wrapping into
 * two or three rows that push the results below the fold.
 */
export const PHONE_SCROLL_ROW =
  'contents max-md:-mx-4 max-md:flex max-md:min-w-0 max-md:basis-[calc(100%+2rem)] max-md:items-center max-md:gap-1 max-md:overflow-x-auto max-md:px-4 max-md:[scrollbar-width:none] max-md:[&>*]:shrink-0'

/** A text button in a list header that is not the page's main action. On a
 * phone these move from the header row into its More menu. */
/** A phone's width less the header's side padding (393 - 2 x 16), with room
 * to spare for wider type. */
const PHONE_TABS_WIDTH = 345

/** Hides a header's text buttons on a phone, where `MoreListActions` holds them. */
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
  /** The page's h1. On a desktop pane the pane header already prints it, so
   * it stays for screen readers and is not printed twice; on a phone, where
   * the pane header is not shown, it is the visible title. */
  title: string
  /** What this list is, beside its name. Hidden on phones, where the title is
   * the whole reference header. */
  subtitle?: React.ReactNode
  /** The page's buttons. On a phone the main one (primary, or marked
   * `data-main` when its look changes with a selection) and any icon buttons
   * stay beside the title; the other text buttons fold into a More
   * menu, so the list starts right under the header. */
  actions?: React.ReactNode
  tabs?: React.ReactNode
}) {
  const phone = usePhone()

  return (
    <header className="flex flex-col gap-1 border-b border-border bg-surface px-4 pt-3 md:px-6 md:pt-4">
      <div className="flex min-h-7 flex-wrap items-center gap-2 max-md:min-h-10 max-md:flex-nowrap">
        <h1 className="text-title max-md:min-w-0 max-md:truncate max-md:text-[18px] max-md:leading-6 md:sr-only">
          {title}
        </h1>
        {subtitle ? (
          <span className="text-body text-fg-muted max-md:hidden">
            {subtitle}
          </span>
        ) : null}
        <span className="flex-1" />
        {actions ? (
          <div
            data-list-actions
            className={cn(
              'flex shrink-0 flex-wrap items-center gap-2 max-md:flex-nowrap',
              // A note in place of the buttons (a read-only role) is prose:
              // it takes the row under the title rather than squeezing it.
              'max-md:has-[>p]:basis-full max-md:has-[>p]:shrink',
              'max-md:[&_[data-slot=button]:not([data-variant=primary]):not([data-main]):not([data-size^=icon])]:hidden',
            )}
          >
            {actions}
          </div>
        ) : null}
        {actions && phone ? <MoreListActions>{actions}</MoreListActions> : null}
      </div>
      <PhoneTabsWidth value={PHONE_TABS_WIDTH}>
        {tabs ? (
          <div className="-mx-4 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0">
            {tabs}
          </div>
        ) : (
          <div className="h-3" />
        )}
      </PhoneTabsWidth>
    </header>
  )
}

/**
 * The phone's More menu for a list header: the same actions rendered again,
 * showing only the text buttons the header row hides. It stays mounted while
 * closed, so a dialog one of them opened keeps its state after the menu shuts.
 * The button appears only when there is something in it.
 */
export function MoreListActions({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const [count, setCount] = useState(0)
  // The menu's content mounts in a portal after the button, so it is watched
  // from the moment it appears rather than from the first render.
  const [root, setRoot] = useState<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    if (!root) return

    const measure = () =>
      setCount(
        [...root.querySelectorAll<HTMLElement>(SECONDARY_ACTION)].filter(
          (el) => getComputedStyle(el).display !== 'none',
        ).length,
      )

    measure()
    const watch = new MutationObserver(measure)

    watch.observe(root, { childList: true, subtree: true, attributes: true })

    // Each action reads as a menu row, and picking one shuts the menu. Its
    // own dialog stays open: it lives on in the mounted menu.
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
            'flex flex-col [&_[data-slot=button]]:w-full [&_[data-slot=button]]:justify-start [&_[data-slot=button]]:border-transparent [&_[data-slot=button]]:bg-transparent [&_[data-slot=button]:hover]:bg-surface-hover',
            '[&_:is(span,div):has([data-slot=button])]:flex [&_:is(span,div):has([data-slot=button])]:flex-col [&_:is(span,div):has([data-slot=button])]:items-stretch',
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
  /** The route owns ordering: it supplies the keys and the handler that
   * applies one. Only then does the toolbar render a Sort menu — a menu that
   * cannot change the query only relabels its own trigger. */
  sorts?: string[]
  sort?: string
  onSort?: (s: string) => void
  showSortValue?: boolean
  /** Accepted from existing callers; the toolbar renders no Group menu while
   * no route owns grouping. */
  groupLabel?: string | false
  filters?: string[]
  onFilter?: (filter: string) => void
  fields?: string[]
  hiddenFields?: string[]
  onToggleField?: (field: string) => void
}

/** The toolbar's Sort/Filter/Fields menus exist only when the route supplies
 * the handler that applies the choice: a registry with no handler renders no
 * control rather than a menu that does nothing. */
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

/** Column visibility for a table the route renders. The route owns the hidden
 * set and applies the toggle; the menu only reflects it. */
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

/** The controls before the toolbar's right edge: Table | Board, Sort and Group, then the page's own. */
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
  /** Table | Board for a record list that can show its workflow as columns. */
  layout?: React.ReactNode
  /** Sort and Group, from the table's own columns (`useListArrange`). */
  arrange?: ListArrange<T>
  /** Column filters: adds the Filter button and the chips under the toolbar. */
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

  // The box holds what was typed and reports a settled value up. Rendering it
  // straight from the route's `q` lost characters: each keystroke navigated, and
  // a re-render with the still-stale param wrote an older value back into the
  // field before the router had caught up.
  // The box holds what was typed and reports the settled value up; the
  // two-nature rule it used to spell out here — adopt a value that changed
  // somewhere else, drop anything still queued from typing — lives in the hook.
  const { value: query, setValue: search } = useSettledValue(
    q ?? '',
    SEARCH_SETTLE_MS,
    onSearch,
  )

  return (
    <>
      <div className="flex flex-wrap items-center gap-1 border-b border-border-subtle px-4 py-2 max-md:flex-nowrap md:px-6">
        <form
          role="search"
          className="relative min-w-0 flex-1 max-md:min-w-[10rem] md:w-[280px] md:flex-none"
          onSubmit={(e) => e.preventDefault()}
        >
          <label>
            <span className="sr-only">{label}</span>
            <Icon
              name="search"
              size={14}
              className="pointer-events-none absolute left-[9px] top-[8px] text-fg-muted max-md:top-[13px]"
            />
            <Input
              type="search"
              placeholder={placeholder}
              value={query}
              className="h-7 pl-7 max-md:h-10 max-md:text-body"
              onChange={(e) => search(e.target.value)}
            />
          </label>
        </form>
        {/* Every list reads the same way: search on the left, in line with
            the first column, and the view controls gathered on the right
            beside Filter, so the toolbar has one rhythm from page to page. */}
        <span className="flex-1 max-md:hidden" />
        {lead ? (
          // On a phone the view controls are icons that share the search
          // box's row, so the first record sits a row higher. Any the row
          // cannot fit scroll sideways rather than wrapping under it.
          <PhoneToolbarRow>{lead}</PhoneToolbarRow>
        ) : null}
        {lead && trailing ? (
          <span aria-hidden className="mx-1 h-4 w-px bg-border max-md:hidden" />
        ) : null}
        {fields?.length && onToggleField ? (
          <FieldsButton
            fields={fields}
            hidden={views.hiddenFields}
            onToggle={onToggleField}
          />
        ) : null}
        {filter ? <ListFilterButton filter={filter} popover={popover} /> : null}
        {right}
      </div>
      {filter ? <ListFilterChips filter={filter} popover={popover} /> : null}
    </>
  )
}

/** The toolbar's view controls: in the flow on a desktop; on a phone one
 * row beside the search box that scrolls sideways, its far edge faded only
 * while there is more to scroll to. */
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

/**
 * A list's footer. The active tab already counts the rows in view, so the
 * footer says nothing until a search or filter hides some of them; then it
 * says how many, with a way back to all of them. It is not shown at all
 * otherwise.
 */
export function ListFooter({
  hidden = 0,
  onShowAll,
  children,
}: {
  /** Rows in the current tab that the search or filter leaves out. */
  hidden?: number
  /** Brings them back. By default it clears the page's `q` and `filter`. */
  onShowAll?: () => void
  /** Something else the footer must say, such as a bulk action's result. */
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

/** "12 hidden by filter · Show all", or nothing when no rows are hidden. */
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
      // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- The page's own search keys pass through unchanged.
      search: ((prev: Record<string, unknown>) => ({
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

/** Rows of skeleton for a list's pendingComponent. */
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

/** Textarea in the input's style. */
export function Textarea({
  className,
  ...props
}: React.ComponentProps<'textarea'>) {
  return (
    <textarea
      className={cn(
        'w-full rounded-md border border-border bg-surface px-2 py-1.5 text-body text-fg placeholder:text-fg-faint focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus aria-invalid:border-danger',
        className,
      )}
      {...props}
    />
  )
}

/** Phone version of a registry table: stacked rows, each at least 56px, whole row tappable. Pair with `max-md:hidden` on the table. */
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

export function MobileList({
  items,
  label,
}: {
  items: MobileItem[]
  label: string
}) {
  const cls =
    'flex min-h-14 w-full cursor-pointer items-center gap-3 border-0 border-b border-border-subtle bg-transparent px-4 py-2 text-left text-body text-fg no-underline hover:bg-row-hover hover:text-fg hover:no-underline'

  return (
    <ul aria-label={label} className="m-0 list-none p-0 md:hidden">
      {items.map((it) => {
        const inner = (
          <>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate font-medium">{it.title}</span>
              <span className="truncate text-label text-fg-muted">
                {it.id ? <span className="mono">{it.id}</span> : null}
                {it.id && it.sub ? ' · ' : null}
                {it.sub}
              </span>
            </span>
            {it.status ? (
              <span className="shrink-0 text-label">{it.status}</span>
            ) : null}
            {it.link ? (
              <span className="shrink-0 text-fg-muted" aria-hidden="true">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                >
                  <path d="M6.5 4.5L10 8l-3.5 3.5" />
                </svg>
              </span>
            ) : null}
          </>
        )

        return (
          <li key={it.key}>
            {it.link ? (
              <Link {...it.link} className={cls}>
                {inner}
              </Link>
            ) : (
              <button
                type="button"
                onClick={it.onSelect}
                aria-pressed={it.selected}
                className={cn(cls, it.selected && 'bg-selection')}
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

/** Classes for a sticky first column when a table scrolls sideways (tablet). */
export const stickyHead =
  'max-xl:sticky max-xl:left-0 max-xl:z-[1] max-xl:shadow-[1px_0_0_var(--border-subtle)]'

export const stickyCell =
  'max-xl:sticky max-xl:left-0 max-xl:z-[1] max-xl:bg-surface max-xl:shadow-[1px_0_0_var(--border-subtle)]'
