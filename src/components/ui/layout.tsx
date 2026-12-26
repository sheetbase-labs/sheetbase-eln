import { useRender } from '@base-ui/react/use-render'
import { HelpText } from './help-text'
import {
  use,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { Breadcrumb } from './breadcrumb'
import type { Crumb } from './breadcrumb'
import { Button } from './button'
import { InspectorButtonContext } from './inspector-button'
import { SectionLayoutContext } from './section-layout'
import type { SectionLayoutMode } from './section-layout'
import { Sheet, SheetContent } from './sheet'
import { usePanelFits } from '#/lib/use-panel-fits'
import { cn } from '#/lib/utils'

export function PageHeader({
  trail,
  title,
  meta,
  actions,
  tabs,
  notice,
  titleLevel = 1,
  paneTitle,
  compact = false,
  wrapTitle = false,
  actionsInline = false,
  className,
}: {
  trail?: readonly Crumb[]
  title: React.ReactNode
  meta?: React.ReactNode
  actions?: React.ReactNode
  tabs?: React.ReactNode

  notice?: React.ReactNode

  titleLevel?: 1 | 2 | 3

  paneTitle?: string

  compact?: boolean

  wrapTitle?: boolean
  /** On a phone, keep the actions on the title's line instead of giving
      labelled actions a row of their own. For one short action, such as a
      link. */
  actionsInline?: boolean
  className?: string
}) {
  const ref = useRef<HTMLElement>(null)
  const collapsed = useCollapsedOnScroll(ref, compact)

  return (
    <header
      ref={ref}
      data-page-header
      data-compact={compact || undefined}
      data-collapsed={collapsed || undefined}
      data-actions-inline={actionsInline || undefined}
      className={cn(
        'group/header flex flex-col gap-1.5 border-b border-border bg-surface px-4 pt-3 md:px-6 md:pt-3.5',
        !tabs && 'pb-3',
        compact && 'max-md:data-[collapsed]:py-2',
        className,
      )}
    >
      <HeaderTrail trail={trail} compact={compact} />
      {/* On a phone every header has one order: the title, then the ID and
          status with the actions at the end of that line. Actions that do not
          fit there start the next line. */}
      <div
        className={cn(
          'group/hd grid items-center gap-x-2 gap-y-1.5',
          'grid-cols-[minmax(10rem,1fr)_auto] max-md:flex max-md:flex-wrap max-md:gap-x-3 max-md:gap-y-1.5',
        )}
      >
        <PageHeaderTitle
          titleLevel={titleLevel}
          paneTitle={paneTitle}
          hasMeta={Boolean(meta)}
          compact={compact}
          wrap={wrapTitle}
        >
          {title}
        </PageHeaderTitle>
        <HeaderActions compact={compact} hasMeta={Boolean(meta)}>
          {actions}
        </HeaderActions>
        <HeaderMeta compact={compact}>{meta}</HeaderMeta>
      </div>
      {notice ? (
        <div
          data-page-notice
          className={cn(
            'mt-0.5',
            compact && 'max-md:group-data-[collapsed]/header:hidden',
          )}
        >
          {notice}
        </div>
      ) : null}
      <HeaderTabs compact={compact}>{tabs}</HeaderTabs>
    </header>
  )
}

const PAGE_TITLE_TAGS = { 1: 'h1', 2: 'h2', 3: 'h3' } as const

function titleClassName(compact: boolean, hasMeta: boolean): string {
  return cn(
    compact && 'max-md:truncate',
    hasMeta ? 'max-md:basis-full' : 'max-md:flex-1 max-md:basis-40',
    // Scrolled down, the title and the actions share the one line left.
    hasMeta &&
      'max-md:group-data-[collapsed]/header:line-clamp-1 max-md:group-data-[collapsed]/header:flex-1 max-md:group-data-[collapsed]/header:basis-32',
  )
}

function PageHeaderTitle({
  titleLevel,
  paneTitle,
  hasMeta,
  compact,
  wrap,
  children,
}: {
  titleLevel: 1 | 2 | 3
  paneTitle?: string
  hasMeta: boolean
  compact: boolean
  wrap: boolean
  children: React.ReactNode
}) {
  const Title = PAGE_TITLE_TAGS[titleLevel]

  return (
    <Title
      data-pane-title={paneTitle}
      className={cn(
        'col-start-1 row-start-1 min-w-0 text-title max-md:text-section max-md:leading-6',
        wrap ? 'line-clamp-2 text-balance break-words' : 'md:truncate',
        titleClassName(compact && !wrap, hasMeta),
      )}
    >
      {children}
    </Title>
  )
}

function HeaderTrail({
  trail,
  compact,
}: {
  trail?: readonly Crumb[]
  compact: boolean
}) {
  if (!trail?.length) return null

  return (
    <div
      className={cn(compact && 'max-md:group-data-[collapsed]/header:hidden')}
    >
      <Breadcrumb trail={trail} />
    </div>
  )
}

function HeaderActions({
  compact,
  hasMeta,
  children,
}: {
  compact: boolean
  hasMeta: boolean
  children?: React.ReactNode
}) {
  // Always present, so a page's Details button has a place beside the actions
  // even when the page has none of its own; empty, it takes no room.
  return (
    <div
      data-page-actions
      className={cn(
        'empty:hidden',
        'col-start-2 row-start-1 flex max-w-full flex-wrap justify-end gap-2',
        'max-md:items-center max-md:justify-start',
        // The ⋯ menu ends every header, after the Details button that a side
        // panel adds here.
        '[&>[data-page-menu]]:order-last',
        hasMeta && 'max-md:order-2',
        !hasMeta &&
          !compact &&
          'max-md:order-last max-md:w-full max-md:[&:not(:has([data-variant=primary]))]:order-none max-md:[&:not(:has([data-variant=primary]))]:w-auto max-md:[&>[data-variant=primary]]:order-first max-md:[&>[data-variant=primary]]:min-w-fit max-md:[&>[data-variant=primary]]:flex-[1_0_auto]',
      )}
    >
      {children}
    </div>
  )
}

function HeaderMeta({
  compact,
  children,
}: {
  compact: boolean
  children?: React.ReactNode
}) {
  const rail = useRef<HTMLDivElement>(null)

  useFitMeta(rail)

  if (!children) return null

  return (
    <div
      ref={rail}
      data-page-meta
      className={cn(
        'col-span-2 row-start-2 max-md:row-start-auto flex min-w-0 items-center gap-x-3.5 gap-y-1 text-label text-fg-muted md:flex-wrap',

        // It fills the line up to the actions and drops its last facts first.
        // The ID and status always show, so when those do not fit beside the
        // actions, the actions wrap.
        'max-md:order-1 max-md:min-w-[min(var(--meta-min,9rem),100%)] max-md:flex-1 max-md:basis-0 max-md:flex-nowrap max-md:overflow-hidden max-md:whitespace-nowrap max-md:[&>*]:shrink-0 max-md:[&>:only-child]:shrink [&>[data-fit-hidden]]:hidden',
        // One plain sentence has no items for the fit to hide, so it wraps
        // instead of clipping at the edge.
        'max-md:[&:not(:has(*))]:basis-full max-md:[&:not(:has(*))]:whitespace-normal',
        compact && 'max-md:group-data-[collapsed]/header:hidden',
      )}
    >
      {children}
    </div>
  )
}

function useFitMeta(rail: React.RefObject<HTMLDivElement | null>) {
  useLayoutEffect(() => {
    const el = rail.current

    if (!el) return

    const fit = () => {
      const items = Array.from(el.children).filter(
        (c): c is HTMLElement => c instanceof HTMLElement,
      )

      for (const item of items) item.removeAttribute('data-fit-hidden')
      const first = items.at(0)
      const second = items.at(1)

      if (first)
        el.style.setProperty(
          '--meta-min',
          `${Math.ceil((second ?? first).getBoundingClientRect().right - first.getBoundingClientRect().left)}px`,
        )

      const limit = el.getBoundingClientRect().right + 0.5
      let hide = false

      for (const [index, item] of items.entries()) {
        if (index > 0 && item.getBoundingClientRect().right > limit) hide = true

        if (hide) item.setAttribute('data-fit-hidden', '')
      }
    }

    fit()

    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    const mutations = new MutationObserver(fit)
    mutations.observe(el, {
      childList: true,
      subtree: true,
      characterData: true,
    })

    return () => {
      observer.disconnect()
      mutations.disconnect()
    }
  }, [rail])
}

function HeaderTabs({
  compact,
  children,
}: {
  compact: boolean
  children?: React.ReactNode
}) {
  if (!children) return null

  return (
    <div
      data-page-tabs
      className={cn(
        '-mx-4 mt-1 max-md:-mt-1 overflow-x-auto px-4 [scrollbar-width:none] md:-mx-6 md:px-6',
        compact && 'max-md:group-data-[collapsed]/header:hidden',
      )}
    >
      {children}
    </div>
  )
}

function useCollapsedOnScroll(
  header: React.RefObject<HTMLElement | null>,
  enabled: boolean,
): boolean {
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => {
    const root = header.current?.parentElement

    if (!enabled || !root) return
    const last = new WeakMap<EventTarget, number>()

    let settledAt = 0

    const change = (next: boolean) => {
      settledAt = Date.now() + 350
      setCollapsed(next)
    }

    const typing = () => {
      const active = document.activeElement

      return (
        active instanceof HTMLElement &&
        (active.isContentEditable ||
          /^(input|textarea|select)$/i.test(active.tagName))
      )
    }

    const onScroll = (event: Event) => {
      const target = event.target

      if (!(target instanceof HTMLElement) || header.current?.contains(target))
        return
      const top = target.scrollTop
      const previous = last.get(target) ?? 0
      last.set(target, top)

      if (typing() || Date.now() < settledAt) return

      if (top < 24) change(false)
      else if (top - previous > 6 && top > 96) change(true)
      else if (previous - top > 6) change(false)
    }

    root.addEventListener('scroll', onScroll, { capture: true, passive: true })

    return () => root.removeEventListener('scroll', onScroll, { capture: true })
  }, [header, enabled])

  return enabled && collapsed
}

function useTuckedAwayWhileScrollingDown(enabled: boolean): boolean {
  const [tucked, setTucked] = useState(false)

  useEffect(() => {
    if (!enabled) return

    const last = new WeakMap<EventTarget, number>()

    const onScroll = (event: Event) => {
      const target = event.target

      const y =
        target instanceof HTMLElement ? target.scrollTop : window.scrollY

      const before = last.get(target ?? window) ?? 0

      if (Math.abs(y - before) < 8) return

      last.set(target ?? window, y)
      setTucked(y > before && y > 80)
    }

    window.addEventListener('scroll', onScroll, {
      capture: true,
      passive: true,
    })

    return () =>
      window.removeEventListener('scroll', onScroll, { capture: true })
  }, [enabled])

  return tucked
}

const INSPECTOR_SIZE = {
  default: 'w-inspector',
  wide: 'w-inspector-wide',
} as const

/**
 * Opens the panel where it does not fit beside the page. It sits with the
 * page's other actions, or floats on a page without an action row.
 */
function InspectorButton({
  label,
  headerSlot,
  onOpen,
}: {
  label: string
  headerSlot: HTMLElement | null
  onOpen: () => void
}) {
  const tuckedAway = useTuckedAwayWhileScrollingDown(headerSlot === null)

  if (headerSlot)
    return createPortal(
      <Button
        data-local-inspector-trigger
        type="button"
        variant="secondary"
        icon="info"
        onClick={onOpen}
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        className="xl:hidden print:hidden"
      />,
      headerSlot,
    )

  return (
    <FloatingPanelButton
      icon="info"
      label={label}
      tuckedAway={tuckedAway}
      onOpen={onOpen}
    />
  )
}

/** Over the page's corner, where the panel does not fit beside it. */
function FloatingPanelButton({
  icon,
  label,
  tuckedAway = false,
  keepLabel,
  onOpen,
}: {
  icon: IconName
  label: string
  tuckedAway?: boolean
  /** Shows its words on a phone too, not only the icon. */
  keepLabel?: boolean
  onOpen: () => void
}) {
  return (
    <Button
      data-local-inspector-trigger
      type="button"
      size="lg"
      variant="secondary"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={label}
      title={label}
      data-tucked={tuckedAway || undefined}
      data-keep-label={keepLabel || undefined}
      className="fixed bottom-[calc(16px+env(safe-area-inset-bottom))] right-4 z-30 rounded-full shadow-overlay transition-[opacity,translate] duration-200 data-[tucked]:pointer-events-none data-[tucked]:translate-y-24 data-[tucked]:opacity-0 data-[tucked]:focus-visible:pointer-events-auto data-[tucked]:focus-visible:translate-y-0 data-[tucked]:focus-visible:opacity-100 xl:hidden print:hidden"
    >
      <Icon name={icon} size={14} />
      {label}
    </Button>
  )
}

export function Inspector({
  className,
  children,
  label = 'Details',
  width,
  size = 'default',
  flush = false,
  onRequest = false,
  addButton,
  open: controlledOpen,
  onOpenChange,
  ...props
}: React.ComponentProps<'aside'> & {
  label?: string
  /** A width the person dragged to; otherwise pick a `size`. */
  width?: number
  size?: keyof typeof INSPECTOR_SIZE
  /** No padding: the panel starts with an `InspectorHeader` and `InspectorBody`. */
  flush?: boolean
  /**
   * Closed until the page sets `open`, on a wide screen too: a column there,
   * a sheet on a narrower one.
   */
  onRequest?: boolean
  /**
   * For a panel that people add from: a button that names what it adds and
   * stays in view wherever the panel does not fit beside the page.
   */
  addButton?: { label: string; onOpen: () => void }

  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [internalOpen, setInternalOpen] = useState(false)
  const open = controlledOpen ?? internalOpen
  const pageShown = use(InspectorButtonContext)
  const ownButton = controlledOpen === undefined && pageShown

  // The details button sits with the page's other actions, so it never floats
  // over the text. A page without an action row keeps the floating button.
  const anchor = useRef<HTMLSpanElement>(null)
  const wide = usePanelFits(anchor)
  const [headerSlot, setHeaderSlot] = useState<HTMLElement | null>(null)

  useEffect(() => {
    const pane = anchor.current?.closest<HTMLElement>(
      '[data-embedded-page], [data-workspace-pane]',
    )

    setHeaderSlot(
      pane?.querySelector<HTMLElement>('[data-page-actions]') ?? null,
    )
  }, [])

  function setOpen(next: boolean) {
    setInternalOpen(next)
    onOpenChange?.(next)
  }

  // Asked for while it already stands beside the page: nothing to open, now or
  // when the pane gets narrower later.
  const alreadyShown = open && wide && !onRequest
  const settle = useEffectEvent(() => setOpen(false))

  useEffect(() => {
    if (alreadyShown) settle()
  }, [alreadyShown])

  return (
    <>
      {onRequest && !open ? null : (
        <aside
          data-local-inspector
          aria-label={label}
          style={width === undefined ? undefined : { width }}
          className={cn(
            'hidden shrink-0 flex-col overflow-auto border-l border-border bg-surface xl:flex',
            INSPECTOR_SIZE[size],
            flush ? 'gap-0 p-0' : 'gap-6 px-5 py-5',
            className,
          )}
          {...props}
        >
          {children}
        </aside>
      )}
      <span ref={anchor} hidden data-inspector-anchor />
      {ownButton ? (
        <InspectorButton
          label={label}
          headerSlot={headerSlot}
          onOpen={() => setOpen(true)}
        />
      ) : null}
      {addButton && !wide ? (
        <FloatingPanelButton icon="plus" keepLabel {...addButton} />
      ) : null}
      <Sheet open={open && !wide} onOpenChange={setOpen}>
        <SheetContent title={label}>
          <div className={cn('flex flex-col', flush ? 'gap-0' : 'gap-5 p-4')}>
            {children}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}

/**
 * The top of a side panel that shows one item: its ID, its name (usually a
 * link to the item), a status line and quick actions. Use it in a `flush`
 * Inspector, followed by `InspectorBody`.
 */
export function InspectorHeader({
  identifier,
  title,
  titleRender,
  status,
  description,
  actions,
  onClose,
  closeLabel,
  children,
}: {
  identifier?: React.ReactNode
  title: React.ReactNode
  /** The element the title renders as, such as a router Link to the item. */
  titleRender?: React.ReactElement
  status?: React.ReactNode
  description?: React.ReactNode
  actions?: React.ReactNode
  onClose?: () => void
  closeLabel?: string
  children?: React.ReactNode
}) {
  const titleClass =
    'break-words font-heading text-doc font-semibold text-fg underline-offset-2 hover:underline'

  return (
    <div
      data-inspector-header
      className="flex shrink-0 flex-col gap-1 border-b border-border px-4 pb-3 pt-3.5"
    >
      <div className="flex items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          {identifier ? (
            <span className="mono text-fg-muted">{identifier}</span>
          ) : null}
          {titleRender ? (
            <InspectorTitleAs render={titleRender} className={titleClass}>
              {title}
            </InspectorTitleAs>
          ) : (
            <h2 className={cn(titleClass, 'm-0 hover:no-underline')}>
              {title}
            </h2>
          )}
        </div>
        {onClose ? (
          <Button
            variant="quiet"
            size="icon"
            icon="x"
            className="-mr-1 shrink-0"
            aria-label={closeLabel}
            onClick={onClose}
          />
        ) : null}
      </div>
      {description ? (
        <p className="m-0 text-label leading-[18px]">{description}</p>
      ) : null}
      {status ? <div className="text-label">{status}</div> : null}
      {children}
      {actions ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">{actions}</div>
      ) : null}
    </div>
  )
}

function InspectorTitleAs({
  render,
  className,
  children,
}: {
  render: React.ReactElement
  className: string
  children: React.ReactNode
}) {
  return useRender({ render, props: { className, children } })
}

/** The padded body of a `flush` Inspector under its `InspectorHeader`. */
export function InspectorBody({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-col gap-4 px-4 py-3.5">{children}</div>
}

export function InspectorSection({
  title,
  action,
  children,
}: {
  title?: React.ReactNode

  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section>
      {title ? (
        <h2
          data-section-heading
          className="mb-2.5 flex items-center gap-2.5 font-display text-body font-semibold leading-5 text-fg"
        >
          <span className="min-w-0 truncate">{title}</span>
          <span aria-hidden className="h-px min-w-4 flex-1 bg-border-subtle" />
          {action ? (
            <span className="shrink-0 font-sans text-label font-normal [&_a:not([data-slot=button])]:text-link">
              {action}
            </span>
          ) : null}
        </h2>
      ) : null}
      {children}
    </section>
  )
}

export function SectionLayout({
  mode,
  children,
}: {
  mode: SectionLayoutMode
  children: React.ReactNode
}) {
  return <SectionLayoutContext value={mode}>{children}</SectionLayoutContext>
}

export function Section({
  title,
  count,
  description,
  action,
  wide = false,
  children,
  className,
}: {
  title: React.ReactNode
  count?: React.ReactNode

  description?: React.ReactNode
  action?: React.ReactNode

  wide?: boolean
  children: React.ReactNode
  className?: string
}) {
  const mode = use(SectionLayoutContext)

  if (mode === 'settings') {
    return (
      <SettingsSection
        title={title}
        count={count}
        description={description}
        action={action}
        wide={wide}
        className={className}
      >
        {children}
      </SettingsSection>
    )
  }

  if (mode === 'nested') {
    return (
      <section className={cn('flex flex-col gap-2.5', className)}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h3 data-section-heading className="text-body font-medium text-fg">
            {title}
          </h3>
          {count != null ? (
            <span className="num -ml-1.5 text-label text-fg-muted">
              {count}
            </span>
          ) : null}
          <span className="flex-1" />
          {action ? (
            <div className="flex flex-wrap items-center gap-2">{action}</div>
          ) : null}
        </div>
        {description ? (
          <p className="-mt-1.5 text-label text-fg-muted text-pretty">
            <HelpText>{description}</HelpText>
          </p>
        ) : null}
        {children}
      </section>
    )
  }

  return (
    <section className={cn('flex flex-col gap-2.5', className)}>
      {/* The heading leads a hairline that runs to the section's actions, so
          each section reads as its own block without a box around it. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <h2 data-section-heading className="text-section">
          {title}
        </h2>
        {count != null ? (
          <span className="num -ml-1 text-label text-fg-muted">{count}</span>
        ) : null}
        <span
          aria-hidden
          data-section-rule
          className="h-px min-w-4 flex-1 bg-border-subtle"
        />
        {/* Actions wrap beneath the heading when the pane is too narrow for
            both, rather than running off its edge. */}
        {action ? (
          <div className="flex flex-wrap items-center justify-end gap-2 max-md:[&_[data-size=md]]:h-8 max-md:[&_[data-size=md]]:px-2.5 [&_a:not([data-slot=button])]:text-link">
            {action}
          </div>
        ) : null}
      </div>
      {description ? (
        <p className="-mt-1 text-label text-fg-muted text-pretty">
          <HelpText>{description}</HelpText>
        </p>
      ) : null}
      {children}
    </section>
  )
}

function SettingsSection({
  title,
  count,
  description,
  action,
  wide,
  children,
  className,
}: {
  title: React.ReactNode
  count?: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  wide: boolean
  children: React.ReactNode
  className?: string
}) {
  return (
    <section
      data-settings-section
      data-wide={wide || undefined}
      className={cn(
        'grid gap-x-10 gap-y-3',
        !wide && '@3xl/settings:grid-cols-[minmax(11rem,15rem)_minmax(0,1fr)]',
        className,
      )}
    >
      <div
        className={cn(
          'flex min-w-0 flex-col gap-1.5',
          wide &&
            '@3xl/settings:grid @3xl/settings:grid-cols-[minmax(0,1fr)_auto] @3xl/settings:items-start @3xl/settings:gap-x-6',
        )}
      >
        <h2 data-section-heading className="text-section text-pretty">
          {title}
          {count != null ? (
            <span className="num ml-2 font-sans text-label font-normal text-fg-muted">
              {count}
            </span>
          ) : null}
        </h2>
        {description ? (
          <p
            className={cn(
              'text-label leading-[18px] text-fg-muted text-pretty',
            )}
          >
            <HelpText>{description}</HelpText>
          </p>
        ) : null}
        {action ? (
          <div
            className={cn(
              'mt-1.5 flex flex-wrap items-center gap-2',
              wide &&
                '@3xl/settings:col-start-2 @3xl/settings:row-span-2 @3xl/settings:row-start-1 @3xl/settings:mt-0',
            )}
          >
            {action}
          </div>
        ) : null}
      </div>
      <SectionLayoutContext value="nested">
        <div data-settings-controls className="flex min-w-0 flex-col gap-4">
          {children}
        </div>
      </SectionLayoutContext>
    </section>
  )
}

function isEmptyValue(value: React.ReactNode) {
  return value == null || value === false || value === '' || value === '—'
}

export function DescriptionList({
  items,
  labelWidth = 104,
  hideEmpty = false,
  className,
}: {
  items: [React.ReactNode, React.ReactNode][]
  labelWidth?: number

  hideEmpty?: boolean
  className?: string
}) {
  const shown = hideEmpty ? items.filter(([, v]) => !isEmptyValue(v)) : items

  if (shown.length === 0) return null

  const seen = new Map<string, number>()

  return (
    <dl
      className={cn('m-0 grid gap-x-3 gap-y-2 text-label', className)}
      style={{ gridTemplateColumns: `${labelWidth}px 1fr` }}
    >
      {shown.map(([k, v]) => {
        const label = String(JSON.stringify(k))
        const count = seen.get(label) ?? 0
        seen.set(label, count + 1)

        return (
          <div
            key={count === 0 ? label : `${label}#${count}`}
            className="contents"
          >
            <dt className="text-fg-muted">{k}</dt>
            <dd className="m-0 min-w-0 font-medium text-fg">{v}</dd>
          </div>
        )
      })}
    </dl>
  )
}

export function Muted({ className, ...props }: React.ComponentProps<'p'>) {
  return (
    <p
      className={cn('m-0 text-label leading-[18px] text-fg-muted', className)}
      {...props}
    />
  )
}
