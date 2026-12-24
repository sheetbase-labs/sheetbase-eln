import { Icon, ICON_NAMES } from '#/components/icons'
import { cn } from '#/lib/utils'

const iconNamed = (value: string | undefined) =>
  ICON_NAMES.find((name) => name === value)

/** A plugin's icon in a quiet square, beside its name in lists and on its page. */
export function PluginMark({
  icon,
  size = 'md',
}: {
  icon?: string
  size?: 'md' | 'lg'
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface-muted text-fg-muted',
        size === 'lg' ? 'size-11' : 'size-9',
      )}
    >
      <Icon name={iconNamed(icon) ?? 'puzzle'} size={size === 'lg' ? 22 : 18} />
    </span>
  )
}
