import * as React from 'react'
import { Toggle as TogglePrimitive } from 'radix-ui'

import { cn } from '#/lib/utils'
import { toggleVariants } from './toggle-variants'
import type { ToggleVariantProps } from './toggle-variants'

const Toggle = React.forwardRef<
  React.ComponentRef<typeof TogglePrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof TogglePrimitive.Root> &
    ToggleVariantProps
>(({ className, variant, size, ...props }, ref) => (
  <TogglePrimitive.Root
    ref={ref}
    className={cn(toggleVariants({ variant, size, className }))}
    {...props}
  />
))

Toggle.displayName = TogglePrimitive.Root.displayName

export { Toggle }
