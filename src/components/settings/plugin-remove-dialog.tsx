import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import { t } from '#/copy'
import type { ExtensionWire } from '#/lib/extensions/client'

/** Asks before a plugin and its code are removed. */
export function PluginRemoveDialog({
  removing,
  hasSetup,
  pending,
  onClose,
  onConfirm,
}: {
  removing: ExtensionWire | null
  hasSetup: boolean
  pending: boolean
  onClose: () => void
  onConfirm: (install: ExtensionWire) => void
}) {
  return (
    <ConfirmDialog
      open={removing !== null}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <ConfirmDialogContent>
        <ConfirmDialogHeader>
          <ConfirmDialogTitle>
            {t('plugins.admin.removeTitle', { name: removing?.name ?? '' })}
          </ConfirmDialogTitle>
          <ConfirmDialogDescription>
            {t('plugins.admin.removeBody')}
            {hasSetup ? ` ${t('plugins.admin.removeSetupKept')}` : ''}
          </ConfirmDialogDescription>
        </ConfirmDialogHeader>
        <ConfirmDialogFooter>
          <ConfirmDialogCancel disabled={pending}>
            {t('common.actions.cancel')}
          </ConfirmDialogCancel>
          <ConfirmDialogAction
            disabled={pending}
            onClick={() => removing && onConfirm(removing)}
          >
            {t('plugins.admin.removeConfirm')}
          </ConfirmDialogAction>
        </ConfirmDialogFooter>
      </ConfirmDialogContent>
    </ConfirmDialog>
  )
}
