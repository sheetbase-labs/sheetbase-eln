import { Button as ButtonPrimitive } from '@base-ui/react/button'
import type { VariantProps } from 'class-variance-authority'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'
import { buttonVariants } from './button-variants'

export { buttonVariants } from './button-variants'

type ButtonProps = ButtonPrimitive.Props &
  VariantProps<typeof buttonVariants> & { icon?: IconName }

export function Button({
  className,
  variant,
  size,
  icon,
  children,
  ...props
}: ButtonProps) {
  return (
    <ButtonPrimitive
      data-slot="button"

      data-size={size ?? 'md'}
      data-variant={variant ?? 'secondary'}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    >
      {icon ? <Icon name={icon} size={size === 'sm' ? 12 : 14} /> : null}
      {children}
    </ButtonPrimitive>
  )
}
