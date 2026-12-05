import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import { t } from '#/copy'

export function ConfirmPrompt({
  message,
  confirmLabel,
  variant = 'primary',
  onConfirm,
  onClose,
}: {
  message: string
  confirmLabel: string
  variant?: 'primary' | 'danger-fill'
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <ConfirmDialog open onOpenChange={(open) => !open && onClose()}>
      <ConfirmDialogContent className="w-[min(440px,calc(100vw-32px))]">
        <ConfirmDialogHeader>
          <ConfirmDialogTitle>{message}</ConfirmDialogTitle>
        </ConfirmDialogHeader>
        <ConfirmDialogFooter>
          <ConfirmDialogCancel>
            {t('common.actions.cancel')}
          </ConfirmDialogCancel>
          <ConfirmDialogAction variant={variant} onClick={onConfirm}>
            {confirmLabel}
          </ConfirmDialogAction>
        </ConfirmDialogFooter>
      </ConfirmDialogContent>
    </ConfirmDialog>
  )
}
