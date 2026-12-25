import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'
import { Icon } from '#/components/icons'
import { cn } from '#/lib/utils'

export function Checkbox({
  className,
  ...props
}: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      nativeButton
      render={<button type="button" />}
      className={cn(
        'inline-flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[4px] border border-border-strong bg-surface text-on-accent transition-[background-color,border-color,scale] duration-150 ease-out active:scale-90 data-checked:border-primary data-checked:bg-primary data-indeterminate:border-primary data-indeterminate:bg-primary data-disabled:cursor-default data-disabled:bg-surface-disabled data-disabled:data-checked:border-primary data-disabled:data-checked:bg-primary data-disabled:data-indeterminate:border-primary data-disabled:data-indeterminate:bg-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator className="group/indicator">
        <Icon
          name="check"
          size={12}
          strokeWidth={2}
          className="group-data-indeterminate/indicator:hidden"
        />
        <Icon
          name="minus"
          size={12}
          strokeWidth={2}
          className="hidden group-data-indeterminate/indicator:block"
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}
