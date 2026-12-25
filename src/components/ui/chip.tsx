import { useRender } from '@base-ui/react/use-render'
import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'

const chipVariants = cva(
  'inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-border text-fg no-underline hover:no-underline [&_svg]:text-fg-muted',
  {
    variants: {
      variant: {
        // A value someone typed, so a long one wraps instead of widening its panel.
        remove:
          'min-h-6 max-w-full gap-1 whitespace-normal wrap-anywhere rounded-md bg-surface pl-2 pr-0.5 text-label',
        toggle:
          'h-7 cursor-pointer gap-1.5 bg-surface px-2.5 text-label hover:bg-surface-hover max-md:h-9',
        nav: 'gap-1.5 hover:bg-surface-hover hover:text-fg',
      },
      size: { sm: '', md: '' },
      selected: {
        true: 'border-selection-border bg-selection font-medium hover:bg-selection',
        false: '',
      },
    },
    compoundVariants: [
      { variant: 'nav', size: 'sm', class: 'h-8 px-3 text-label max-md:h-9' },
      {
        variant: 'nav',
        size: 'md',
        class: 'h-9 cursor-pointer px-3.5 text-body',
      },
    ],
    defaultVariants: { variant: 'toggle', size: 'sm' },
  },
)

type ChipProps = Omit<VariantProps<typeof chipVariants>, 'selected'> & {
  pressed?: boolean

  current?: boolean
  icon?: IconName

  count?: number

  removeLabel?: string
  onRemove?: () => void
  className?: string

  render?: React.ReactElement
  children?: React.ReactNode
}

export function Chip({
  variant = 'toggle',
  size,
  icon,
  count,
  pressed,
  current,
  removeLabel,
  onRemove,
  className,
  render,
  children,
  ...props
}: ChipProps & Omit<React.ComponentProps<'button'>, keyof ChipProps>) {
  const selected = variant === 'toggle' ? Boolean(pressed) : Boolean(current)

  return useRender({
    render,
    defaultTagName: variant === 'remove' ? 'span' : 'button',
    props: {
      'data-slot': 'chip',
      className: cn(chipVariants({ variant, size, selected }), className),
      ...(variant === 'remove'
        ? null
        : variant === 'toggle'
          ? { type: 'button', 'aria-pressed': Boolean(pressed) }
          : { 'aria-current': current ? 'page' : undefined }),
      ...props,
      children: (
        <>
          {icon ? <Icon name={icon} size={12} /> : null}
          {children}
          {count != null ? (
            <span className="num font-normal text-fg-muted">{count}</span>
          ) : null}
          {variant === 'remove' ? (
            <button
              type="button"
              aria-label={removeLabel}
              onClick={onRemove}
              className="inline-flex size-[18px] shrink-0 cursor-pointer items-center justify-center rounded-sm border-0 bg-transparent text-fg-muted hover:bg-surface-hover hover:text-fg"
            >
              <Icon name="x" size={10} />
            </button>
          ) : null}
        </>
      ),
    },
  })
}
