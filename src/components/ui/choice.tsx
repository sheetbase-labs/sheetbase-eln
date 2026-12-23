import { Checkbox } from './checkbox'
import { Radio } from './radio-group'
import { cn } from '#/lib/utils'

const cls =
  'group flex cursor-pointer items-start gap-2 rounded-md border border-border bg-surface px-2.5 py-2 text-label leading-[17px] hover:bg-surface-hover has-data-checked:border-ring has-data-checked:bg-selection-subtle has-data-disabled:cursor-default has-data-disabled:bg-surface-disabled has-data-disabled:text-fg-muted'

function Body({
  title,
  children,
}: {
  title: React.ReactNode
  children?: React.ReactNode
}) {
  return (
    <span className="min-w-0">
      <span className="block font-medium text-fg">{title}</span>
      {children ? (
        <span className="block text-fg-muted">{children}</span>
      ) : null}
    </span>
  )
}

export function Choice({
  value,
  title,
  children,
  disabled,
  className,
}: {
  value: string
  title: React.ReactNode
  children?: React.ReactNode
  disabled?: boolean
  className?: string
}) {
  return (
    <label className={cn(cls, className)}>
      <Radio value={value} disabled={disabled} className="mt-px" />
      <Body title={title}>{children}</Body>
    </label>
  )
}

const plain =
  'group flex cursor-pointer items-start gap-2 text-body has-data-disabled:cursor-default has-data-disabled:text-fg-muted'

/**
 * A checkbox with its label. `variant="card"` (default) draws the bordered
 * option box used in pickers; `variant="plain"` is a bare row for forms and
 * settings, where the box would be noise.
 */
export function ChoiceCheckbox({
  title,
  children,
  className,
  variant = 'card',
  ...props
}: Omit<React.ComponentProps<typeof Checkbox>, 'title'> & {
  title: React.ReactNode
  variant?: 'card' | 'plain'
}) {
  return (
    <label className={cn(variant === 'card' ? cls : plain, className)}>
      <Checkbox className="mt-px" {...props} />
      {variant === 'card' ? (
        <Body title={title}>{children}</Body>
      ) : (
        <span className="min-w-0">
          <span className="block">{title}</span>
          {children ? (
            <span className="mt-0.5 block text-label text-fg-muted">
              {children}
            </span>
          ) : null}
        </span>
      )}
    </label>
  )
}
