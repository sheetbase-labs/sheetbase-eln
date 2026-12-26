import type { ReactNode } from 'react'

import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { Button } from '#/components/ui/button'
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

/** The parts of a pipeline, down the side; on a phone, a strip across the top. */
export function BoardRail({
  label,
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLElement> & { label: string }) {
  return (
    <nav aria-label={label} className={cn('pb-rail', className)} {...rest}>
      {children}
    </nav>
  )
}

export function BoardRailItem({
  icon,
  kind,
  summary,
  count,
  countWarn,
  state,
  bad,
  selected,
  label,
  onSelect,
}: {
  icon: IconName
  kind: string
  summary: string
  count?: ReactNode
  countWarn?: boolean
  state?: ReactNode
  bad?: boolean
  selected: boolean
  label: string
  onSelect: () => void
}) {
  return (
    <button
      type="button"
      className="pb-rail-item"
      aria-label={label}
      aria-current={selected ? 'step' : undefined}
      onClick={onSelect}
    >
      <span className="ic">
        <Icon name={icon} size={14} />
        {bad ? <span className="bad" /> : null}
      </span>
      <span className="body">
        <span className="top">
          <span className="k">{kind}</span>
          <span className={cn('num', countWarn && 'warn')}>{count}</span>
        </span>
        <span className="s" title={summary}>
          {summary}
        </span>
        {state ? <span className="st">{state}</span> : null}
      </span>
    </button>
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
