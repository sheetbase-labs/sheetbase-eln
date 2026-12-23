import type { ReactNode } from 'react'

import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { Button } from '#/components/ui/button'
import { Card } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { Status } from '#/components/ui/status'
import type { Tone } from '#/components/ui/status'
import { TabsList, TabsRoot, TabsTab } from '#/components/ui/tabs'
import { Textarea } from '#/components/ui/textarea'
import { cn } from '#/lib/utils'
import './board.css'

export function BoardScope({
  className,
  children,
}: {
  className?: string
  children: ReactNode
}) {
  return <div className={cn('pb-scope', className)}>{children}</div>
}

export function BoardList({ children }: { children: ReactNode }) {
  return (
    <Card padding="none" className="pb-list">
      {children}
    </Card>
  )
}

export function BoardHead({
  kind,
  step,
  rows,
  state,
}: {
  kind: string
  step: string
  rows: string
  state: string
}) {
  return (
    <div className="pb-head max-md:hidden">
      <span />
      <span>{kind}</span>
      <span>{step}</span>
      <span className="r">{rows}</span>
      <span>{state}</span>
      <span />
    </div>
  )
}

export function BoardBlock({
  ends,
  selected,
  children,
}: {
  ends?: boolean
  selected?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={cn('pb-blk', ends && 'pb-ends', selected && 'pb-sel')}
      aria-current={selected ? 'step' : undefined}
    >
      {children}
    </div>
  )
}

export function BoardRow({
  icon,
  kind,
  summary,
  summaryTitle,
  detail,
  rows,
  rowsWarn,
  status,
  expanded,
  label,
  onSelect,
  menu,
}: {
  icon: IconName
  kind: string
  summary: ReactNode

  summaryTitle?: string

  detail?: string
  rows?: string
  rowsWarn?: boolean
  status?: ReactNode
  expanded?: boolean
  label?: string
  onSelect?: () => void
  menu?: ReactNode
}) {
  return (
    <div className="pb-row">
      <span className="ic">
        <Icon name={icon} size={14} />
      </span>
      <span className="k">{kind}</span>
      <span className="s" title={summaryTitle}>
        {onSelect ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={label}
            onClick={onSelect}
          >
            {summary}
            {detail ? <span className="when">{detail}</span> : null}
          </button>
        ) : (
          <>
            {summary}
            {detail ? <span className="when">{detail}</span> : null}
          </>
        )}
      </span>
      <span className={cn('rows num', rowsWarn && 'warn')}>{rows}</span>
      <span className="st">{status}</span>
      {menu ?? <span />}
    </div>
  )
}

export function BoardAdd({
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('pb-add', className)} {...rest}>
      {children}
    </div>
  )
}

export function BoardIo({
  rows,
}: {
  rows: Array<{
    label: string
    value: ReactNode
    count?: ReactNode
    mine?: boolean
  }>
}) {
  return (
    <Card padding="none" tone="plain" className="pb-io">
      {rows.map((row) => (
        <div key={row.label} className={row.mine ? 'me' : undefined}>
          <span className="lab">{row.label}</span>
          <span>{row.value}</span>
          <span className="cnt num">{row.count}</span>
        </div>
      ))}
    </Card>
  )
}

const SQL_WORDS =
  /\b(SELECT|FROM|WHERE|AS|ROUND|CASE|WHEN|THEN|ELSE|END|JOIN|LEFT|INNER|ON|AND|OR|NOT|IN|IS|NULL|CAST|NULLIF|COALESCE|true|false)\b/

function sqlLine(line: string): ReactNode[] {
  const seen = new Map<string, number>()

  const nextKey = (prefix: string, value: string) => {
    const base = `${prefix}:${value}`
    const occurrence = seen.get(base) ?? 0

    seen.set(base, occurrence + 1)

    return `${base}#${occurrence}`
  }

  return line.split(/('[^']*'|"[^"]*")/).flatMap((part) => {
    if (part.startsWith("'"))
      return [
        <span key={nextKey('s', part)} className="str">
          {part}
        </span>,
      ]

    if (part.startsWith('"')) return [part]

    return part.split(SQL_WORDS).flatMap((piece) => {
      if (SQL_WORDS.test(piece))
        return [
          <span key={nextKey('k', piece)} className="kw">
            {piece}
          </span>,
        ]

      return piece.split(/\b(previous)\b/).map((bit) =>
        bit === 'previous' ? (
          <span key={nextKey('r', bit)} className="ref">
            {bit}
          </span>
        ) : (
          bit
        ),
      )
    })
  })
}

function lineKeys(lines: string[]): string[] {
  const seen = new Map<string, number>()

  return lines.map((line) => {
    const occurrence = seen.get(line) ?? 0

    seen.set(line, occurrence + 1)

    return `${line}#${occurrence}`
  })
}

export function BoardCode({
  lines,
  label,
}: {
  lines: string[]
  label?: string
}) {
  const keys = lineKeys(lines)

  return (
    <pre className="code" aria-label={label}>
      {lines.map((line, i) => (
        <span key={keys[i]} className="l">
          {sqlLine(line)}
        </span>
      ))}
    </pre>
  )
}

export function BoardSegmented({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Array<{ value: string; label: string }>
  value: string
  onChange: (value: string) => void
}) {
  // Arrow keys only move focus: some of these switches save as soon as they
  // change (agent permission levels), so picking takes a click, Enter or Space.
  return (
    <TabsRoot value={value} onValueChange={(next) => onChange(String(next))}>
      <TabsList variant="segment" aria-label={label} activateOnFocus={false}>
        {options.map((o) => (
          <TabsTab key={o.value} variant="segment" value={o.value}>
            {o.label}
          </TabsTab>
        ))}
      </TabsList>
    </TabsRoot>
  )
}

/** A dense-board button: the shared Button, where an icon-only one is quiet. */
export function BoardButton({
  variant = 'default',
  size = 'md',
  iconOnly,
  className,
  type = 'button',
  ...rest
}: Omit<React.ComponentProps<typeof Button>, 'variant' | 'size'> & {
  variant?: 'default' | 'primary' | 'quiet' | 'danger'
  size?: 'md' | 'sm'
  iconOnly?: boolean
}) {
  const plain = iconOnly ? 'quiet' : 'secondary'

  return (
    <Button
      type={type}
      variant={variant === 'default' ? plain : variant}
      size={iconOnly && size === 'md' ? 'icon' : size}
      className={cn(
        iconOnly && size === 'sm' && 'w-7 px-0 max-md:w-8 max-md:px-0',
        className,
      )}
      {...rest}
    />
  )
}

export function BoardInput({
  mono,
  className,
  ...rest
}: Omit<React.ComponentProps<typeof Input>, 'size' | 'className'> & {
  mono?: boolean
  className?: string
}) {
  return <Input size="sm" className={cn(mono && 'mono', className)} {...rest} />
}

export function BoardTextarea({
  className,
  ...rest
}: React.ComponentProps<typeof Textarea>) {
  return (
    <Textarea
      className={cn(
        'block min-h-[30px] resize-none [field-sizing:content]',
        className,
      )}
      {...rest}
    />
  )
}

export function BoardSelect(
  props: Omit<React.ComponentProps<typeof Select>, 'size'>,
) {
  return <Select size="sm" {...props} />
}

export function BoardStatus({
  tone,
  children,
}: {
  tone: Tone
  children: ReactNode
}) {
  return <Status tone={tone}>{children}</Status>
}
