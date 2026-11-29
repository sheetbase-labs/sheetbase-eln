import { useContext, useRef } from 'react'
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'
import { Icon } from '#/components/icons'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { TabIndicator } from '#/components/ui/tab-indicator'
import { useTabRail } from '#/components/ui/tab-rail'
import { PhoneTabsWidth, phoneTabsThatFit } from '#/components/ui/phone-tabs'
import { t } from '#/copy'
import { cn } from '#/lib/utils'

/**
 * The tab family — one contract, two modes.
 *
 * Before this module the job was done six times: two differently shaped
 * `SearchTabs` (one in `inventory/list.tsx`, one in
 * `projects/search-tabs.tsx` repeating the same class literal character for
 * character), a `RouteTabs` with no consumers, `LinkTabs`, `SegmentLinks` and
 * the Base UI parts themselves — and six routes hand-rolled the strip anyway.
 * The same "which view am I looking at" affordance therefore announced itself
 * three ways: `role="tablist"`/`role="tab"` with no keyboard path at all,
 * `role="group"` with `aria-pressed`, and a `<nav>` of links.
 *
 * The two modes are the two jobs:
 *
 * - **`mode="state"`** — the tabs change what is shown in place. A real
 *   tablist: `role="tablist"` / `role="tab"`, roving focus, ArrowLeft and
 *   ArrowRight with Home/End at the ends (Up/Down are not part of a horizontal
 *   tablist — they belong to a vertical one, and to the browser's scrolling),
 *   `aria-selected`, and activation that follows focus — the APG's
 *   recommendation when the panels are cheap, and what the Inbox has shipped
 *   since QA3-inbox-3. `aria-controls` is wired to a `TabsPanel` when one is
 *   rendered, and omitted when the route renders its own content (a dangling
 *   `aria-controls` is an axe violation).
 * - **`mode="url"`** — each tab is its own URL. A `<nav>` of links: Tab reaches
 *   each one, Enter follows it, and the current tab carries
 *   `aria-current="page"`. No `aria-selected` and no roving focus here, on
 *   purpose: a link is navigation, not an in-page tab, and the arrow-key
 *   contract belongs to the tablist. `aria-selected` on a link is not a valid
 *   announcement — it is what made the hand-rolled strips lie to a screen
 *   reader.
 *
 * Both modes take the same `items` (`key`, `label`, `count`), the same
 * accessible `label` and the same `variant`, so a strip's appearance and its
 * announcement are decided once, here, rather than by the screen that renders
 * it.
 *
 * `TabsRoot`, `TabsList`, `TabsTab` and `TabsPanel` are the Base UI parts,
 * exported for the two consumers that compose panels with their own chrome
 * interleaved (the record and notebook inspectors). They are the same parts
 * `Tabs` renders; they are not a second implementation.
 */

/** One tab. `link` is required in URL mode and unused in state mode. */
export interface TabItem {
  /**
   * The key `value` is matched against, and React's key for the item. Required
   * in state mode, where it is the tab's value. Optional in URL mode: a strip
   * whose tabs are distinct paths is identified by those paths, so only a strip
   * whose tabs share one path (a `?tab=` list) needs to name them.
   */
  key?: string
  label: React.ReactNode
  /** Trailing count; nothing is rendered when it is undefined. */
  count?: React.ReactNode
  link?: LinkProps
  /**
   * Set the tab apart at the far end of the strip, for the one tab that is
   * about the thing rather than part of it (a record's History).
   */
  end?: boolean
}

/** The far-end tab's push; on a phone the row scrolls, so every tab stays in order. */
const END = 'md:ml-auto'

/**
 * The push for one item: only the first far-end tab takes it, so several
 * far-end tabs sit together at the end rather than spreading across the row.
 */
function endPush(items: readonly { end?: boolean }[], index: number) {
  return items.findIndex((item) => item.end) === index ? END : undefined
}

/**
 * How a strip is drawn: `strip` is the section row that sits under a page
 * header, `segment` a compact "one of N" control inside a toolbar, and `chip`
 * the rounded pill row the phone layouts scroll sideways.
 */
export type TabVariant = 'strip' | 'segment' | 'chip'

const ITEM: Record<TabVariant, string> = {
  // The focus outline is drawn inside the item (`-outline-offset-2`): a strip
  // scrolls sideways in its rail, and an outer ring would be clipped by it.
  strip:
    'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-transparent bg-transparent px-0.5 text-body font-medium text-fg-muted no-underline transition-[color,background-color,border-color] duration-150 ease-out hover:text-fg hover:no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus max-md:h-11',
  segment:
    'inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-2 text-label font-medium text-fg-muted no-underline transition-[color,background-color,border-color] duration-150 ease-out hover:text-fg hover:no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus max-md:h-8',
  chip: 'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-3 text-label text-fg no-underline transition-[color,background-color,border-color] duration-150 ease-out hover:bg-surface-hover hover:text-fg hover:no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus max-md:h-9',
}

/**
 * The current tab's tokens, behind a variant so they always beat the item's
 * own resting tokens (`border-transparent`, `text-fg-muted`, `border-border`).
 * Plain utilities of the same property are ordered by Tailwind, not by the
 * class attribute, so appending `border-link` to a link that already carries
 * `border-transparent` loses and the current tab shows no underline. A variant
 * is emitted after every plain utility, so these always win.
 *
 * Written out twice, for a link's `aria-current="page"` and for a tab's
 * `data-active`: Tailwind reads the class names as text in this file, so a name
 * composed at runtime (`data-active:${token}`) is a name it never generates.
 */
const ACTIVE_LINK: Record<TabVariant, string> = {
  strip: 'aria-[current=page]:border-fg aria-[current=page]:text-fg',
  segment:
    'aria-[current=page]:bg-surface aria-[current=page]:text-fg aria-[current=page]:shadow-[0_0_0_1px_var(--border)]',
  chip: 'aria-[current=page]:border-border-strong aria-[current=page]:bg-nav-selected aria-[current=page]:font-medium aria-[current=page]:hover:bg-nav-selected',
}

const ACTIVE_DATA: Record<TabVariant, string> = {
  strip: 'data-active:border-fg data-active:text-fg',
  segment:
    'data-active:bg-surface data-active:text-fg data-active:shadow-[0_0_0_1px_var(--border)]',
  chip: 'data-active:border-border-strong data-active:bg-nav-selected data-active:font-medium data-active:hover:bg-nav-selected',
}

/** The strip's own container: the rail for `strip` and `chip`, the control body for `segment`. */
const LIST: Record<TabVariant, string> = {
  strip:
    'relative flex gap-5 max-md:gap-x-4 overflow-x-auto whitespace-nowrap [scrollbar-width:none]',
  segment:
    'relative flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-md border border-border bg-surface-muted p-0.5 [scrollbar-width:none]',
  chip: 'flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none]',
}

function TabCount({ count }: { count?: React.ReactNode }) {
  if (count == null) return null

  // The space is explicit: without it the tab's accessible name runs the label
  // and the count together ("All4"), which is what a screen reader reads out.
  return (
    <>
      {' '}
      <span className="num text-label font-normal text-fg-muted">{count}</span>
    </>
  )
}

export const TabsRoot = TabsPrimitive.Root
export const TabsPanel = TabsPrimitive.Panel

/** Strips and segments slide their current mark; a chip row keeps its pills. */
const SLIDES: Record<TabVariant, boolean> = {
  strip: true,
  segment: true,
  chip: false,
}

export function TabsList({
  variant = 'strip',
  className,
  children,
  ...props
}: TabsPrimitive.List.Props & { variant?: TabVariant }) {
  const rail = useRef<HTMLDivElement>(null)

  useTabRail(rail)

  return (
    <TabsPrimitive.List
      ref={rail}
      // Arrow keys select as they move focus, for both modes' consumers: the
      // panels are cheap in-page content, which is the case the APG recommends
      // automatic activation for.
      activateOnFocus
      data-tabs={variant}
      className={cn(LIST[variant], className)}
      {...props}
    >
      {children}
      {SLIDES[variant] ? <TabIndicator /> : null}
    </TabsPrimitive.List>
  )
}

export function TabsTab({
  variant = 'strip',
  className,
  ...props
}: TabsPrimitive.Tab.Props & { variant?: TabVariant }) {
  return (
    <TabsPrimitive.Tab
      className={cn(ITEM[variant], ACTIVE_DATA[variant], className)}
      {...props}
    />
  )
}

export type TabsProps =
  | {
      mode: 'state'
      items: readonly (TabItem & { key: string })[]
      /** The key of the tab whose content is shown. */
      value: string
      onValueChange: (key: string) => void
      /** The tab list's accessible name. */
      label: string
      variant?: TabVariant
      className?: string
    }
  | {
      mode: 'url'
      items: readonly (TabItem & { link: LinkProps })[]
      /**
       * The key of the tab the current URL shows. Omit it when each tab's own
       * path identifies it: the router decides then, and the item's
       * `link.activeOptions` still applies (an index tab passes `exact`, so it
       * is not also current under its own children). Pass it when several tabs
       * share one path and differ by a search parameter the link does not
       * repeat in full — a list filtered by `?tab=`, where nothing in the URL
       * matching alone can tell the tabs apart.
       */
      value?: string
      /** The nav's accessible name. */
      label: string
      variant?: TabVariant
      className?: string
      /**
       * A long strip on a phone: keep this many tabs in the row (and whichever
       * tab is current) and move the rest into a More menu, so ten views are
       * one row instead of three. Desktop shows every tab.
       */
      phoneKeep?: number
      /** A list's tabs: each link keeps the column `filter` the page holds. */
      keepFilter?: boolean
    }

/** The tab strip: `mode="state"` for in-page tabs, `mode="url"` for tabs that are routes. */
export function Tabs(props: TabsProps) {
  return props.mode === 'url' ? (
    <UrlTabs {...props} />
  ) : (
    <StateTabs {...props} />
  )
}

function StateTabs({
  label,
  items,
  value,
  onValueChange,
  variant = 'strip',
  className,
}: Extract<TabsProps, { mode: 'state' }>) {
  return (
    <TabsRoot
      value={value}
      onValueChange={(next) => onValueChange(String(next))}
      className="flex min-w-0 flex-col"
    >
      <TabsList variant={variant} aria-label={label} className={className}>
        {items.map((item, index) => (
          <TabsTab
            key={item.key}
            value={item.key}
            variant={variant}
            className={item.end ? endPush(items, index) : undefined}
          >
            {item.label}
            <TabCount count={item.count} />
          </TabsTab>
        ))}
      </TabsList>
    </TabsRoot>
  )
}

/**
 * A list's column filter stays when its tab changes: a link with its own
 * search object keeps whatever `filter` the page it leaves already holds.
 */
function carryFilter<Item extends { link: LinkProps }>(item: Item): Item {
  const search: unknown = item.link.search

  if (
    search === null ||
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- A link's search is an object or an updater function.
    typeof search !== 'object' ||
    'filter' in search
  )
    return item

  // SAFETY: The updater reads one key of the current page's search; the link's own keys stay as written.
  const carried = ((prev: { filter?: unknown }) => ({
    ...search,
    filter: prev.filter,
  })) as LinkProps['search']

  return { ...item, link: { ...item.link, search: carried } }
}

function UrlTabs({
  label,
  items: tabItems,
  value,
  variant = 'strip',
  className,
  phoneKeep: ownPhoneKeep,
  keepFilter = false,
}: Extract<TabsProps, { mode: 'url' }>) {
  const phoneWidth = useContext(PhoneTabsWidth)
  const rail = useRef<HTMLElement>(null)

  useTabRail(rail)

  const phoneKeep =
    ownPhoneKeep ??
    (phoneWidth === undefined
      ? undefined
      : phoneTabsThatFit(tabItems, phoneWidth))

  const items = keepFilter ? tabItems.map(carryFilter) : tabItems

  // The tabs a phone moves into the More menu: those past `phoneKeep`, except
  // the one you are on, which stays in the row so you can see where you are.
  const tuckedItems = items.filter(
    (item, index) =>
      phoneKeep !== undefined &&
      index >= phoneKeep &&
      (value === undefined || item.key !== value),
  )

  const tucked = new Set(tuckedItems)

  return (
    <nav
      ref={rail}
      aria-label={label}
      data-tabs={variant}
      className={cn(LIST[variant], className)}
    >
      {items.map((item, index) => {
        const current = value === undefined ? undefined : item.key === value

        return (
          <Link
            // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- an item that declares neither a key nor a link target has no identity but its fixed position in the tab list.
            key={item.key ?? item.link.to ?? index}
            {...item.link}
            aria-current={current ? 'page' : undefined}
            className={cn(
              ITEM[variant],
              ACTIVE_LINK[variant],
              item.end && endPush(items, index),
              tucked.has(item) && 'max-md:hidden',
            )}
            // Where the caller names the current key, only that key is current:
            // the router's own match is narrowed to the same URL, so its
            // `aria-current` can never disagree with the key. Without a key the
            // router's match is the only rule there is (a path per tab), and the
            // search is left out of it — a filter in the query string must not
            // unhighlight the section you are standing in.
            // The router marks its match with `aria-current="page"`, which is
            // what `ACTIVE_LINK` styles; no extra class is added for it.
            activeProps={{}}
            activeOptions={{
              exact: value !== undefined,
              includeSearch: value !== undefined,
              ...item.link.activeOptions,
            }}
          >
            {item.label}
            <TabCount count={item.count} />
          </Link>
        )
      })}
      {tucked.size > 0 ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={t('notebook.inspector.moreTabsAriaLabel')}
            className={cn(ITEM[variant], 'md:hidden')}
          >
            {t('notebook.inspector.moreTabs')}
            <Icon name="chevronDown" size={12} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-[180px]">
            {tuckedItems.map((item, index) => (
              <DropdownMenuLinkItem
                // react-doctor-disable-next-line react-doctor/no-array-index-as-key -- an item without a key or link target is identified by its fixed position.
                key={item.key ?? item.link.to ?? index}
                render={<Link {...item.link} />}
              >
                {item.label}
                <TabCount count={item.count} />
              </DropdownMenuLinkItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
      {SLIDES[variant] ? <TabIndicator /> : null}
    </nav>
  )
}
