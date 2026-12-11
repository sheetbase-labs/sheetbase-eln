import { useContext, useRef } from 'react'
import { z } from 'zod'
import { Tabs as TabsPrimitive } from '@base-ui/react/tabs'
import { Link, useMatchRoute } from '@tanstack/react-router'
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
import {
  DEFAULT_PHONE_TABS_WIDTH,
  PhoneTabsWidth,
  phoneTabsThatFit,
} from '#/components/ui/phone-tabs'
import { t } from '#/copy'
import { cn } from '#/lib/utils'

export interface TabItem {
  key?: string
  label: React.ReactNode

  count?: React.ReactNode
  link?: LinkProps

  end?: boolean
}

const END = 'md:ml-auto'

function endPush(items: readonly { end?: boolean }[], index: number) {
  return items.findIndex((item) => item.end) === index ? END : undefined
}

function tabItemKey(item: TabItem): string {
  return item.key ?? item.link?.to ?? JSON.stringify(item.label)
}

export type TabVariant = 'strip' | 'segment' | 'chip'

const ITEM: Record<TabVariant, string> = {
  strip:
    'inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 border-0 border-b-2 border-transparent bg-transparent px-0.5 text-body font-medium text-fg-muted no-underline transition-[color,background-color,border-color] duration-150 ease-out hover:text-fg hover:no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus max-md:h-11',
  segment:
    'inline-flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm px-2 text-label font-medium text-fg-muted no-underline transition-[color,background-color,border-color] duration-150 ease-out hover:text-fg hover:no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus max-md:h-8',
  chip: 'inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-3 text-label text-fg no-underline transition-[color,background-color,border-color] duration-150 ease-out hover:bg-surface-hover hover:text-fg hover:no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus max-md:h-9',
}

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

const LIST: Record<TabVariant, string> = {
  strip:
    'relative flex gap-5 max-md:gap-x-4 overflow-x-auto whitespace-nowrap [scrollbar-width:none]',
  segment:
    'relative flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-md border border-border bg-surface-muted p-0.5 [scrollbar-width:none]',
  chip: 'flex items-center gap-1.5 overflow-x-auto whitespace-nowrap [scrollbar-width:none]',
}

function TabCount({ count }: { count?: React.ReactNode }) {
  if (count == null) return null

  return (
    <>
      {' '}
      <span className="num text-label font-normal text-fg-muted">{count}</span>
    </>
  )
}

export const TabsRoot = TabsPrimitive.Root
export const TabsPanel = TabsPrimitive.Panel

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

      value: string
      onValueChange: (key: string) => void

      label: string
      variant?: TabVariant
      className?: string
    }
  | {
      mode: 'url'
      items: readonly (TabItem & { link: LinkProps })[]

      value?: string

      label: string
      variant?: TabVariant
      className?: string

      phoneKeep?: number

      keepFilter?: boolean
    }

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

function carryFilter<Item extends { link: LinkProps }>(item: Item): Item {
  const search = z.record(z.string(), z.json()).safeParse(item.link.search).data

  if (!search || 'filter' in search) return item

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
  const contextWidth = useContext(PhoneTabsWidth)

  // A strip that does not fit a phone tucks its last tabs under More instead of
  // cutting one off mid-word; chips and segments keep scrolling.
  const phoneWidth =
    contextWidth ?? (variant === 'strip' ? DEFAULT_PHONE_TABS_WIDTH : undefined)

  const rail = useRef<HTMLElement>(null)

  useTabRail(rail)

  const matchRoute = useMatchRoute()

  // The open tab always stays in the row on a phone: by key when the page names
  // one, otherwise by the route that is showing.
  const currentIndex =
    value === undefined
      ? tabItems.findIndex((item) =>
          Boolean(
            matchRoute({
              to: item.link.to,
              params: item.link.params,
              fuzzy: false,
            }),
          ),
        )
      : tabItems.findIndex((item) => item.key === value)

  const phoneKeep =
    ownPhoneKeep ??
    (phoneWidth === undefined
      ? undefined
      : phoneTabsThatFit(tabItems, phoneWidth, currentIndex))

  const items = keepFilter ? tabItems.map(carryFilter) : tabItems

  const tuckedItems = items.filter(
    (_item, index) =>
      phoneKeep !== undefined && index >= phoneKeep && index !== currentIndex,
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
            key={tabItemKey(item)}
            {...item.link}
            aria-current={current ? 'page' : undefined}
            className={cn(
              ITEM[variant],
              ACTIVE_LINK[variant],
              item.end && endPush(items, index),
              tucked.has(item) && 'max-md:hidden',
            )}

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
            {tuckedItems.map((item) => (
              <DropdownMenuLinkItem
                key={tabItemKey(item)}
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
