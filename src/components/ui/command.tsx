import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { Dialog, DialogContent } from './dialog'
import { Popover, PopoverContent, PopoverTrigger } from './popover'
import { Kbd } from './kbd'
import { Skeleton } from './skeleton'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

type Ctx = {
  query: string
  setQuery: (q: string) => void
  active: string | null
  setActive: (v: string) => void
  shouldFilter: boolean
  listId: string
  count: number
  loading: boolean
  setLoading: (l: boolean) => void

  list: boolean
  setList: (mounted: boolean) => void

  modified: React.RefObject<boolean>
  beside: React.RefObject<boolean>
  below: React.RefObject<boolean>
}

const CommandContext = createContext<Ctx | null>(null)

const useCommand = () => {
  const c = useContext(CommandContext)

  if (!c) throw new Error('Command parts must be inside <Command>')

  return c
}

const optionId = (listId: string, value: string) =>
  `${listId}-${value.replace(/[^\w-]/g, '_')}`

const matches = (query: string, words: string[]) => {
  const q = query.trim().toLowerCase()

  if (!q) return true
  const hay = words.join(' ').toLowerCase()

  return q.split(/\s+/).every((term) => hay.includes(term))
}

export function Command({
  label,
  query: queryProp,
  onQueryChange,
  shouldFilter = true,
  loop = true,
  loading: loadingProp,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'onKeyDown'> & {
  label: string
  query?: string
  onQueryChange?: (q: string) => void
  shouldFilter?: boolean
  loop?: boolean

  loading?: boolean
}) {
  const [queryState, setQueryState] = useState('')
  const query = queryProp ?? queryState

  const setQuery = useCallback(
    (q: string) => {
      onQueryChange?.(q)

      if (queryProp === undefined) setQueryState(q)
    },
    [onQueryChange, queryProp],
  )

  const [active, setActive] = useState<string | null>(null)
  const [count, setCount] = useState(-1)
  const [busy, setBusy] = useState(false)
  const loading = loadingProp ?? busy
  const [list, setList] = useState(false)
  const listId = useId()
  const root = useRef<HTMLDivElement>(null)
  const modified = useRef(false)
  const beside = useRef(false)
  const below = useRef(false)

  const items = () => [
    ...(root.current?.querySelectorAll<HTMLElement>(
      '[data-command-item]:not([aria-disabled="true"])',
    ) ?? []),
  ]

  useLayoutEffect(() => {
    const els = items()
    const n = root.current?.querySelectorAll('[data-command-item]').length ?? 0

    if (n !== count) setCount(n)

    if (!els.some((e) => e.dataset.value === active)) {
      const first = els[0]?.dataset.value ?? null

      if (first !== active) setActive(first)
    }
  })

  useLayoutEffect(() => {
    setActive(items()[0]?.dataset.value ?? null)
  }, [query])

  const move = (to: HTMLElement | undefined) => {
    if (!to) return
    setActive(to.dataset.value!)
    to.scrollIntoView({ block: 'nearest' })
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    const els = items()
    const i = els.findIndex((x) => x.dataset.value === active)

    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()

      if (!els.length) return
      const d = e.key === 'ArrowDown' ? 1 : -1

      const n =
        i < 0
          ? 0
          : loop
            ? (i + d + els.length) % els.length
            : Math.max(0, Math.min(els.length - 1, i + d))

      move(els[n])
    } else if (
      (e.key === 'Home' || e.key === 'End') &&
      !(e.target instanceof HTMLInputElement)
    ) {
      e.preventDefault()
      move(e.key === 'Home' ? els[0] : els[els.length - 1])
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      if (i >= 0) {
        e.preventDefault()

        modified.current = e.metaKey || e.ctrlKey
        beside.current = e.altKey && !modified.current
        below.current = beside.current && e.shiftKey
        els[i].click()
        modified.current = false
        beside.current = false
        below.current = false
      }
    }
  }

  const context = useMemo(
    () => ({
      query,
      setQuery,
      active,
      setActive,
      shouldFilter,
      listId,
      count,
      loading,
      setLoading: setBusy,
      list,
      setList,
      modified,
      beside,
      below,
    }),
    [
      query,
      setQuery,
      active,
      shouldFilter,
      listId,
      count,
      loading,
      list,
      setActive,
      setBusy,
      setList,
    ],
  )

  return (
    <CommandContext.Provider value={context}>
      <div
        ref={root}
        data-slot="command"
        aria-label={label}
        onKeyDown={onKeyDown}
        className={cn('flex min-h-0 flex-col', className)}
        {...props}
      >
        {children}
      </div>
    </CommandContext.Provider>
  )
}

export function CommandInput({
  className,
  rowClassName,
  placeholder,
  icon = 'search',
  autoFocus = true,
  onValueChange,
  trailing,
  ...props
}: Omit<React.ComponentProps<'input'>, 'value' | 'onChange'> & {
  icon?: IconName | false
  onValueChange?: (value: string) => void

  rowClassName?: string

  trailing?: React.ReactNode
}) {
  const c = useCommand()

  return (
    <div
      className={cn(
        'flex h-11 shrink-0 items-center gap-2.5 border-b border-border-subtle px-3.5 max-md:h-14',
        rowClassName,
      )}
    >
      {icon ? <Icon name={icon} size={16} className="text-fg-muted" /> : null}
      <input
        value={c.query}
        onChange={(e) => {
          c.setQuery(e.target.value)
          onValueChange?.(e.target.value)
        }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        role="combobox"
        aria-expanded={c.list}
        aria-controls={c.list ? c.listId : undefined}
        aria-autocomplete="list"
        aria-label={placeholder}
        aria-activedescendant={
          c.list && c.active ? optionId(c.listId, c.active) : undefined
        }
        className={cn(
          'min-w-0 flex-1 border-0 bg-transparent font-sans text-prose text-fg outline-none placeholder:text-fg-faint',
          className,
        )}
        {...props}
      />
      {trailing}
    </div>
  )
}

export function CommandList({
  className,
  label = t('settings.uiKit.command.results'),
  ...props
}: React.ComponentProps<'div'> & { label?: string }) {
  const c = useCommand()
  const { setList } = c

  useLayoutEffect(() => {
    setList(true)

    return () => setList(false)
  }, [setList])

  return (
    <div
      id={c.listId}
      role="listbox"
      aria-label={label}
      aria-busy={c.loading || undefined}
      className={cn(
        'min-h-0 flex-1 overflow-auto overscroll-contain py-1',
        className,
      )}
      {...props}
    />
  )
}

export function CommandGroup({
  heading,
  action,
  className,
  children,
}: {
  heading?: React.ReactNode
  action?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  const id = useId()

  return (
    <div
      role="group"
      aria-labelledby={heading ? id : undefined}
      className={cn('[&:not(:has([data-command-item]))]:hidden', className)}
    >
      {heading ? (
        <div
          id={id}
          role="presentation"
          className="flex items-baseline justify-between px-3.5 pb-1 pt-2 text-caption font-medium text-fg-muted"
        >
          {heading}
          {action}
        </div>
      ) : null}
      {children}
    </div>
  )
}

export function CommandItem({
  value,
  keywords = [],
  disabled,
  onSelect,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'onSelect'> & {
  value: string
  keywords?: string[]
  disabled?: boolean

  onSelect?: (
    value: string,
    newTab: boolean,
    beside: boolean,
    below: boolean,
  ) => void
}) {
  const c = useCommand()

  if (c.shouldFilter && !matches(c.query, [value, ...keywords])) return null
  const on = c.active === value

  return (
    <div
      id={optionId(c.listId, value)}
      role="option"
      data-command-item=""
      data-value={value}
      aria-selected={on}
      aria-disabled={disabled || undefined}
      onMouseMove={() => {
        if (!disabled && !on) c.setActive(value)
      }}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        if (!disabled)
          onSelect?.(
            value,
            c.modified.current,
            c.beside.current,
            c.below.current,
          )
      }}
      className={cn(
        'mx-1 flex min-h-8 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-1.5 text-body text-fg max-md:min-h-11 aria-disabled:cursor-default aria-disabled:text-fg-faint aria-selected:bg-selection [&_svg]:text-fg-muted',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export function CommandEmpty({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}) {
  const c = useCommand()

  if (c.count !== 0 || c.loading) return null

  return (
    <div
      role="status"
      className={cn('px-3.5 py-6 text-body text-fg-muted', className)}
    >
      {children}
    </div>
  )
}

export function CommandLoading({
  loading,
  label = t('common.states.searching'),
  rows = 3,
}: {
  loading: boolean
  label?: string
  rows?: number
}) {
  const c = useCommand()
  const { setLoading } = c

  useLayoutEffect(() => {
    setLoading(loading)
  }, [loading, setLoading])

  if (!loading) return null

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex flex-col gap-1 px-1 py-1"
    >
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className="flex h-9 items-center gap-2.5 px-2.5"
        >
          <Skeleton className="size-3.5 rounded-sm" />
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-3" style={{ width: `${46 - i * 9}%` }} />
        </div>
      ))}
    </div>
  )
}

export function CommandSeparator({ className }: { className?: string }) {
  return <hr className={cn('my-1 h-px border-0 bg-border-subtle', className)} />
}

export function CommandFooter({
  className,
  children,
  hints = true,
}: {
  className?: string
  children?: React.ReactNode
  hints?: boolean
}) {
  return (
    <div
      className={cn(
        'flex shrink-0 items-center gap-3.5 border-t border-border-subtle bg-surface-muted px-3.5 py-2 text-label text-fg-muted max-md:min-h-12 max-md:pb-[max(8px,env(safe-area-inset-bottom))] [&>span]:whitespace-nowrap',
        className,
      )}
    >
      {hints ? (
        <>
          <span className="max-md:hidden">
            <Kbd>↑</Kbd> <Kbd>↓</Kbd> move
          </span>
          <span className="max-md:hidden">
            <Kbd>↵</Kbd> choose
          </span>
          <span className="max-md:hidden">
            <Kbd>{t('settings.uiKit.command.esc')}</Kbd> close
          </span>
        </>
      ) : null}
      {children}
    </div>
  )
}

export function CommandDialog({
  open,
  onOpenChange,
  title,
  className,
  finalFocus,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /**
   * Where the keyboard goes once the dialog closes, unless the person has
   * already moved it to another field by then.
   */
  finalFocus?: React.RefObject<HTMLElement | null>
  className?: string
  children: React.ReactNode
}) {
  const popup = useRef<HTMLDivElement>(null)

  const focusAfterClosing = () => {
    const focused = document.activeElement

    const movedOn =
      focused !== null &&
      focused !== document.body &&
      !popup.current?.contains(focused)

    return movedOn ? false : (finalFocus?.current ?? true)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={popup}
        finalFocus={finalFocus ? focusAfterClosing : undefined}
        className={cn(
          'top-20 w-[min(560px,calc(100vw-32px))] transition-none',
          className,
        )}
      >
        <DialogPrimitive.Title className="sr-only">
          {title}
        </DialogPrimitive.Title>
        {children}
      </DialogContent>
    </Dialog>
  )
}

export function CommandPopover({
  trigger,
  open,
  onOpenChange,
  align = 'start',
  className,
  children,
}: {
  trigger: React.ReactElement
  open: boolean
  onOpenChange: (open: boolean) => void
  align?: 'start' | 'end' | 'center'
  className?: string
  children: React.ReactNode
}) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger render={trigger} />
      <PopoverContent
        align={align}
        className={cn(
          'flex max-h-[min(420px,70vh)] w-[min(420px,calc(100vw-32px))] flex-col',
          className,
        )}
      >
        {children}
      </PopoverContent>
    </Popover>
  )
}
