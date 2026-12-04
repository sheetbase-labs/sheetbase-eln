import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'

export function undoToast<Undone>(
  message: string,
  undo: () => Promise<Undone> | Undone,

  onUndone?: () => void,
): void {
  toast(message, {
    action: {
      label: t('common.actions.undo'),
      onClick: () => {
        void (async () => {
          try {
            await undo()
            toast(t('common.states.undone'))
            onUndone?.()
          } catch (error) {
            toast.error(t('common.states.couldNotUndo'), {
              description: error instanceof Error ? error.message : undefined,
            })
          }
        })()
      },
    },
  })
}
