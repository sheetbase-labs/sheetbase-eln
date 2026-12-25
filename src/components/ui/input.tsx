import { HelpText } from './help-text'
import { Input as InputPrimitive } from '@base-ui/react/input'
import { cn } from '#/lib/utils'
import { FieldInvalid, useFieldInvalid } from '#/lib/field-invalid'

/**
 * `size="sm"` matches `Select size="sm"` and `Button size="sm"` for dense
 * boards (pipeline and sheet boards, toolbars). Forms keep the default.
 */
export function Input({
  className,
  size = 'md',
  ...props
}: Omit<InputPrimitive.Props, 'size'> & { size?: 'md' | 'sm' }) {
  const invalid = useFieldInvalid()

  return (
    <InputPrimitive
      aria-invalid={invalid}
      data-slot="input"
      data-size={size}
      className={cn(
        size === 'sm' ? 'h-[26px] text-label' : 'h-[30px] text-body',
        'w-full rounded-md border border-border bg-surface px-2 text-fg transition-[border-color,box-shadow] duration-150 ease-out placeholder:text-fg-faint focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus aria-invalid:border-danger aria-invalid:shadow-[0_0_0_1px_var(--danger)]',
        className,
      )}
      {...props}
    />
  )
}

export function Field({
  label,
  hint,
  error,
  required,
  children,
  className,
}: {
  label: React.ReactNode
  hint?: React.ReactNode
  error?: React.ReactNode
  required?: boolean
  children: React.ReactNode
  className?: string
}) {
  return (
    <label
      data-invalid={error ? '' : undefined}
      className={cn('flex flex-col gap-1 text-label', className)}
    >
      <span className="font-medium text-fg">
        {label}
        {required ? (
          <span aria-hidden="true" className="text-fg-muted">
            {' '}
            *
          </span>
        ) : null}
      </span>
      <FieldInvalid value={Boolean(error)}>{children}</FieldInvalid>
      {error ? (
        <span role="alert" className="text-danger-text">
          {error}
        </span>
      ) : hint ? (
        <span className="text-fg-muted">
          <HelpText>{hint}</HelpText>
        </span>
      ) : null}
    </label>
  )
}

export function FieldRow({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      className={cn('flex flex-wrap items-end gap-x-2 gap-y-3', className)}
      {...props}
    />
  )
}
