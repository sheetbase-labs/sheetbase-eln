import { Button } from './button'
import { Tooltip } from './tooltip'
import type { IconName } from '#/components/icons'

type ButtonProps = React.ComponentProps<typeof Button>

export type IconButtonProps = Omit<
  ButtonProps,
  'aria-label' | 'children' | 'icon' | 'size' | 'title'
> & {
  label: string
  icon: IconName
  size?: 'icon' | 'icon-lg'
}

export function IconButton({
  label,
  icon,
  size = 'icon',
  variant = 'quiet',
  ...props
}: IconButtonProps) {
  return (
    <Tooltip content={label}>
      <Button
        variant={variant}
        size={size}
        icon={icon}
        aria-label={label}
        {...props}
      />
    </Tooltip>
  )
}
