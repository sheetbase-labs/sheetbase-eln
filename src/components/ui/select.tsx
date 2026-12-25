import { Icon } from '#/components/icons'
import { cn } from '#/lib/utils'
import { useFieldInvalid } from '#/lib/field-invalid'

const sizes = {
  md: {
    wrapper: 'h-[30px] max-md:h-10 text-body',
    select: 'pr-7',
    icon: 14,
  },
  sm: {
    wrapper: 'h-[26px] max-md:h-8 text-label',
    select: 'pr-6',
    icon: 12,
  },
} as const

export type SelectSize = keyof typeof sizes

export function Select({
  className,
  size = 'md',
  invalid,
  children,
  ...props
}: Omit<React.ComponentProps<'select'>, 'size'> & {
  size?: SelectSize
  invalid?: boolean
}) {
  const fieldInvalid = useFieldInvalid()

  return (
    <span className={cn('relative block', sizes[size].wrapper, className)}>
      <select
        data-slot="select"
        aria-invalid={invalid || fieldInvalid}
        className={cn(
          'h-full w-full cursor-pointer appearance-none rounded-md border border-border bg-surface pl-2 text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus aria-invalid:border-danger aria-invalid:shadow-[0_0_0_1px_var(--danger)] disabled:cursor-default disabled:bg-surface-disabled disabled:text-fg-muted',
          sizes[size].select,
        )}
        {...props}
      >
        {children}
      </select>
      <Icon
        name="chevronDown"
        size={sizes[size].icon}
        className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-fg-muted"
      />
    </span>
  )
}
