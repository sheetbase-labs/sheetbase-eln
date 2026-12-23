import { Slider as SliderPrimitive } from '@base-ui/react/slider'
import { cn } from '#/lib/utils'

/** A single-value slider, such as zoom or a position along a sequence. */
export function Slider({
  className,
  ...props
}: SliderPrimitive.Root.Props<number>) {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      className={cn('flex w-full touch-none items-center', className)}
      {...props}
    >
      <SliderPrimitive.Control className="flex h-5 w-full items-center data-disabled:opacity-50">
        <SliderPrimitive.Track className="h-1 w-full rounded-full bg-surface-muted">
          <SliderPrimitive.Indicator className="rounded-full bg-primary" />
          <SliderPrimitive.Thumb className="size-3.5 rounded-full border border-primary bg-surface shadow-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus" />
        </SliderPrimitive.Track>
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
  )
}
