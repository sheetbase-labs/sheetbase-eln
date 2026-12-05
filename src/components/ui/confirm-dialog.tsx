import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'

import { Button } from './button'
import { DialogClose, DialogContent, DialogFooter } from './dialog'

export const ConfirmDialog = DialogPrimitive.Root

export function ConfirmDialogContent({
  children,
  ...props
}: React.ComponentProps<typeof DialogContent>) {
  return (
    <DialogContent role="alertdialog" {...props}>
      {children}
    </DialogContent>
  )
}

export const ConfirmDialogFooter = DialogFooter

export function ConfirmDialogTrigger({
  children,
  asChild = true,
  ...props
}: Omit<
  React.ComponentProps<typeof DialogPrimitive.Trigger>,
  'children' | 'render'
> & {
  asChild?: boolean
  children: React.ReactNode
}) {
  if (asChild) {
    // SAFETY: `asChild` means the caller passes the element that becomes the

    return (
      <DialogPrimitive.Trigger
        {...props}
        render={children as React.ReactElement}
      />
    )
  }

  return (
    <DialogPrimitive.Trigger {...props}>{children}</DialogPrimitive.Trigger>
  )
}

export function ConfirmDialogHeader({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <div
      className={className ?? 'border-b border-border-subtle px-5 pb-3 pt-4'}
    >
      {children}
    </div>
  )
}

export function ConfirmDialogTitle({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <DialogPrimitive.Title
      className={className ?? 'font-heading text-doc font-semibold text-fg'}
    >
      {children}
    </DialogPrimitive.Title>
  )
}

export function ConfirmDialogDescription({
  children,
  className,
}: {
  children: React.ReactNode
  className?: string
}) {
  return (
    <DialogPrimitive.Description
      className={className ?? 'mt-0.5 text-caption text-fg-muted'}
    >
      {children}
    </DialogPrimitive.Description>
  )
}

export function ConfirmDialogCancel({
  children,
  className,
  disabled,
}: {
  children?: React.ReactNode
  className?: string
  disabled?: boolean
}) {
  return (
    <DialogClose render={<Button className={className} disabled={disabled} />}>
      {children ?? 'Cancel'}
    </DialogClose>
  )
}

export function ConfirmDialogAction({
  children,
  onClick,
  className,
  variant = 'primary',
  disabled,
}: {
  children: React.ReactNode
  onClick?: () => void
  className?: string
  variant?: 'primary' | 'danger-fill'
  disabled?: boolean
}) {
  return (
    <DialogClose
      render={
        <Button
          variant={variant}
          className={className}
          onClick={onClick}
          disabled={disabled}
        />
      }
    >
      {children}
    </DialogClose>
  )
}

export function ConfirmRemoveDialog({
  open,
  onOpenChange,
  title,
  body,
  cancelLabel,
  confirmLabel,
  onConfirm,
  confirming = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: React.ReactNode
  body: React.ReactNode
  cancelLabel: React.ReactNode
  confirmLabel: React.ReactNode
  onConfirm: () => void
  confirming?: boolean
}) {
  return (
    <ConfirmDialog open={open} onOpenChange={onOpenChange}>
      <ConfirmDialogContent>
        <ConfirmDialogHeader>
          <ConfirmDialogTitle>{title}</ConfirmDialogTitle>
          <ConfirmDialogDescription>{body}</ConfirmDialogDescription>
        </ConfirmDialogHeader>
        <ConfirmDialogFooter>
          <ConfirmDialogCancel>{cancelLabel}</ConfirmDialogCancel>
          <ConfirmDialogAction
            variant="danger-fill"
            disabled={confirming}
            onClick={onConfirm}
          >
            {confirmLabel}
          </ConfirmDialogAction>
        </ConfirmDialogFooter>
      </ConfirmDialogContent>
    </ConfirmDialog>
  )
}
