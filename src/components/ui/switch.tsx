import { Switch as SwitchPrimitive } from '@base-ui/react/switch'

import { cn } from '#/lib/utils'

/** An on/off switch for something that takes effect at once. */
export function Switch({ className, ...props }: SwitchPrimitive.Root.Props) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      nativeButton
      render={<button type="button" />}
      className={cn(
        'relative inline-flex h-[18px] w-8 shrink-0 cursor-pointer items-center rounded-full bg-border-strong p-0.5 transition-[background-color] duration-150 ease-out data-checked:bg-primary data-disabled:cursor-default data-disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb className="size-3.5 rounded-full bg-surface shadow-sm transition-transform duration-150 ease-out data-checked:translate-x-3.5" />
    </SwitchPrimitive.Root>
  )
}
