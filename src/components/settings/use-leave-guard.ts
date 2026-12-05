import { usePendingEdit } from '#/lib/pending-edits'
import { usePaneContext } from '#/components/workspace/workspace-navigation'

export function useLeaveGuard({
  dirty,
  label,
  canSave = true,
  save,
  discard,
}: {
  dirty: boolean
  label: string
  canSave?: boolean
  save: () => Promise<boolean>
  discard: () => void
}) {
  const paneId = usePaneContext().paneId

  usePendingEdit({
    dirty,
    label,
    paneId,
    save: async () => canSave && (await save()),
    discard,
  })
}
