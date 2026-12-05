import { Collapsible as CollapsiblePrimitive } from '@base-ui/react/collapsible'
import { Icon } from '#/components/icons'
import { cn } from '#/lib/utils'

export const Collapsible = CollapsiblePrimitive.Root

export function CollapsibleTrigger({
  className,
  children,
  ...props
}: CollapsiblePrimitive.Trigger.Props) {
  return (
    <CollapsiblePrimitive.Trigger
      data-slot="collapsible-trigger"
      className={cn(
        'group inline-flex cursor-pointer items-center gap-1 rounded-sm text-label text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus',
        className,
      )}
      {...props}
    >
      <Icon
        name="chevronRight"
        size={12}
        className="shrink-0 text-fg-muted transition-transform duration-150 ease-out group-data-[panel-open]:rotate-90 motion-reduce:transition-none"
      />
      {children}
    </CollapsiblePrimitive.Trigger>
  )
}

export function CollapsiblePanel({
  className,
  children,
  ...props
}: CollapsiblePrimitive.Panel.Props) {
  return (
    <CollapsiblePrimitive.Panel
      data-slot="collapsible-panel"
      className={cn(
        'transition-opacity duration-150 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none',
        className,
      )}
      {...props}
    >
      {children}
    </CollapsiblePrimitive.Panel>
  )
}
