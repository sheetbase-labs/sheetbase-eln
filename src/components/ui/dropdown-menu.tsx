import { Children, isValidElement } from 'react'
import { Menu as MenuPrimitive } from '@base-ui/react/menu'
import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { cn } from '#/lib/utils'
import { useFloatingBoundary } from '#/lib/visible-area'

export const DropdownMenu = MenuPrimitive.Root
export const DropdownMenuTrigger = MenuPrimitive.Trigger

/** Once one item has an icon or a tick, the items without one line up with it. */
const ALIGN_WITH_ICONS =
  '[&:has([data-menu-icon])_[data-slot=dropdown-menu-item]:not(:has([data-menu-icon]))]:pl-[30px]'

export function DropdownMenuContent({
  className,
  align = 'start',
  side = 'bottom',
  sideOffset = 4,
  children,
  ...props
}: MenuPrimitive.Popup.Props &
  Pick<MenuPrimitive.Positioner.Props, 'align' | 'side' | 'sideOffset'>) {
  return (
    <MenuPrimitive.Portal>
      <MenuPositioner align={align} side={side} sideOffset={sideOffset}>
        <MenuPrimitive.Popup
          data-slot="dropdown-menu-content"
          className={cn(
            'flex max-h-(--available-height) min-w-[200px] max-w-[min(360px,var(--available-width))] flex-col overflow-y-auto overscroll-contain rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-overlay outline-none origin-(--transform-origin) transition-[opacity,scale] duration-150 ease-out data-ending-style:scale-[.97] data-ending-style:opacity-0 data-ending-style:duration-100 data-starting-style:scale-[.97] data-starting-style:opacity-0',
            ALIGN_WITH_ICONS,
            className,
          )}
          {...props}
        >
          {children}
        </MenuPrimitive.Popup>
      </MenuPositioner>
    </MenuPrimitive.Portal>
  )
}

function MenuPositioner(props: MenuPrimitive.Positioner.Props) {
  return (
    <MenuPrimitive.Positioner
      className="z-50 outline-none"
      {...useFloatingBoundary()}
      {...props}
    />
  )
}

const itemCls =
  'flex h-[30px] w-full shrink-0 cursor-pointer select-none items-center gap-2 rounded-sm px-2 text-body text-fg no-underline max-md:h-10 outline-none hover:no-underline data-highlighted:bg-surface-hover data-highlighted:text-fg data-disabled:cursor-default data-disabled:text-fg-faint [&_svg]:text-fg-muted'

type ItemExtras = { icon?: IconName; hint?: React.ReactNode; danger?: boolean }

function ItemInner({
  icon,
  hint,
  children,
}: ItemExtras & { children?: React.ReactNode }) {
  const text = !Children.toArray(children).some((child) =>
    isValidElement(child),
  )

  return (
    <>
      {icon ? <Icon name={icon} size={14} data-menu-icon="" /> : null}
      <span
        className={cn(
          'min-w-0 flex-1 truncate',
          !text && 'flex items-center gap-2 [&_svg]:shrink-0',
        )}
      >
        {children}
      </span>
      {hint ? (
        <span className="ml-auto text-label text-fg-muted">{hint}</span>
      ) : null}
    </>
  )
}

export function DropdownMenuItem({
  className,
  icon,
  hint,
  danger,
  children,
  ...props
}: MenuPrimitive.Item.Props & ItemExtras) {
  return (
    <MenuPrimitive.Item
      data-slot="dropdown-menu-item"
      className={cn(itemCls, danger && 'text-danger-text', className)}
      {...props}
    >
      <ItemInner icon={icon} hint={hint}>
        {children}
      </ItemInner>
    </MenuPrimitive.Item>
  )
}

/** A menu line that switches one thing on or off. The menu stays open. */
export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: MenuPrimitive.CheckboxItem.Props) {
  return (
    <MenuPrimitive.CheckboxItem
      data-slot="dropdown-menu-item"
      className={cn(itemCls, className)}
      {...props}
    >
      <span className="flex w-3.5 shrink-0">
        <MenuPrimitive.CheckboxItemIndicator className="flex">
          <Icon name="check" size={14} />
        </MenuPrimitive.CheckboxItemIndicator>
      </span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </MenuPrimitive.CheckboxItem>
  )
}

export function DropdownMenuLinkItem({
  className,
  icon,
  hint,
  danger,
  children,
  closeOnClick = true,
  ...props
}: MenuPrimitive.LinkItem.Props & ItemExtras) {
  return (
    <MenuPrimitive.LinkItem
      data-slot="dropdown-menu-item"
      className={cn(itemCls, danger && 'text-danger-text', className)}
      closeOnClick={closeOnClick}
      {...props}
    >
      <ItemInner icon={icon} hint={hint}>
        {children}
      </ItemInner>
    </MenuPrimitive.LinkItem>
  )
}

export function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof MenuPrimitive.Separator>) {
  return (
    <MenuPrimitive.Separator
      className={cn('my-1 h-px bg-border-subtle', className)}
      {...props}
    />
  )
}

export function DropdownMenuLabel({
  className,
  ...props
}: MenuPrimitive.GroupLabel.Props) {
  return (
    <MenuPrimitive.GroupLabel
      className={cn(
        'px-2 pb-0.5 pt-1.5 text-caption font-medium text-fg-muted',
        className,
      )}
      {...props}
    />
  )
}

export const DropdownMenuGroup = MenuPrimitive.Group
