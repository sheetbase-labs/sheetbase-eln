import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'
import { useDraftText } from '../use-draft-text'

const CHIP =
  'inline-flex h-7 max-w-full items-center whitespace-nowrap gap-1.5 rounded-md border border-border bg-surface-muted pl-2 pr-1.5 font-sans text-body font-medium text-fg hover:bg-surface-hover'

export function TokenSelect({
  label,
  value,
  placeholder,
  options,
  onChange,
  icon,
  lead,
  trail,
  mark,
  className,
}: {
  label: string
  value: string

  placeholder: string
  options: Array<{ value: string; label: string }>
  onChange: (value: string) => void
  icon?: IconName

  lead?: string

  trail?: string

  mark?: (chosen: { value: string; label: string }) => React.ReactNode
  className?: string
}) {
  const chosen = options.find((option) => option.value === value)

  return (
    <span
      className={cn(
        CHIP,
        'relative',
        !chosen && 'border-dashed text-fg-muted',
        className,
      )}
    >
      {lead ? <span>{lead}</span> : null}
      {icon && !chosen ? (
        <Icon name={icon} size={14} className="text-fg-muted" />
      ) : null}
      {chosen && mark ? mark(chosen) : null}
      <span className="truncate">{chosen?.label ?? placeholder}</span>
      {trail && chosen ? <span>{trail}</span> : null}
      <Icon name="chevronDown" size={12} className="text-fg-muted" />
      <select
        aria-label={label}
        value={chosen ? value : ''}
        onChange={(event) => onChange(event.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      >
        {chosen ? null : (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </span>
  )
}

export function TokenInput({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  suffix,
  className,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  type?: 'text' | 'number'
  placeholder?: string
  suffix?: string
  className?: string
}) {
  return (
    <label className={cn(CHIP, 'cursor-text', className)}>
      <input
        aria-label={label}
        type={type}
        inputMode={type === 'number' ? 'decimal' : undefined}
        step={type === 'number' ? 'any' : undefined}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        style={{ width: `${Math.max(4, value.length + 2)}ch` }}
        className="min-w-[4ch] max-w-[24ch] bg-transparent text-fg outline-none placeholder:text-fg-muted"
      />
      {suffix ? <span className="text-fg-muted">{suffix}</span> : null}
    </label>
  )
}

/** A token whose value is stored as a number or a list, not as its text. */
export function TokenDraft<T>({
  value,
  format,
  parse,
  onChange,
  ...props
}: Omit<React.ComponentProps<typeof TokenInput>, 'value' | 'onChange'> & {
  value: T
  format: (value: T) => string
  parse: (text: string) => T
  onChange: (value: T) => void
}) {
  const { text, read } = useDraftText(value, format, parse)

  return (
    <TokenInput
      {...props}
      value={text}
      onChange={(next) => onChange(read(next))}
    />
  )
}

export function TokenAdd({
  children,
  onClick,
  ...props
}: React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-7 items-center gap-1.5 rounded-md border border-dashed border-border bg-transparent px-2 font-sans text-body text-fg-muted hover:bg-surface-hover"
      {...props}
    >
      {children}
    </button>
  )
}
