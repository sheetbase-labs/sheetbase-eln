import { useRender } from '@base-ui/react/use-render'
import { cva } from 'class-variance-authority'
import type { VariantProps } from 'class-variance-authority'

import { cn } from '#/lib/utils'

const cardVariants = cva('min-w-0 rounded-card border border-border', {
  variants: {
    padding: {
      none: 'p-0',
      sm: 'px-3 py-2',
      md: 'p-3',
      lg: 'p-4',
    },
    tone: {
      surface: 'bg-surface',
      muted: 'bg-surface-muted',
      plain: '',
    },
  },
  defaultVariants: { padding: 'md', tone: 'surface' },
})

export type CardProps = VariantProps<typeof cardVariants> & {
  className?: string
  render?: React.ReactElement
  children?: React.ReactNode
}

/**
 * The one bounded surface: a 1px border, the card corner and a padding step.
 * Use it for any box with a border around content. A box around a table is
 * `TableBox`; a coloured callout is `Notice`; a floating box is `Popover`.
 */
export function Card({
  padding,
  tone,
  className,
  render,
  children,
  ...props
}: CardProps & Omit<React.ComponentProps<'div'>, keyof CardProps>) {
  return useRender({
    render: render ?? <div />,
    props: {
      ...props,
      'data-slot': 'card',
      className: cn(cardVariants({ padding, tone }), className),
      children,
    },
  })
}
