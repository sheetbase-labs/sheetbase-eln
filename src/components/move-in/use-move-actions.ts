import { useMutation, useQueryClient } from '@tanstack/react-query'

import { toast } from '#/components/ui/sonner'
import { createDataClient } from '#/lib/data-client'
import {
  moveQueryKeys,
  resumeLabMove,
  stopLabMove,
  undoLabMove,
} from '#/lib/move-in/client'
import type { LabMove, MoveStatus } from '#/lib/move-in/client'
import type { JsonObject } from '#/lib/workspace-admin'

const client = createDataClient()

const messageOf = (cause: unknown) =>
  cause instanceof Error ? cause.message : String(cause)

/** Stop, resume and undo, each showing its new status at once. */
export function useMoveActions(moveId: string) {
  const queryClient = useQueryClient()
  const key = moveQueryKeys.move(moveId)

  /** Show the new status at once; the database confirms it on the next read. */
  const show = (status: MoveStatus) =>
    queryClient.setQueryData<LabMove>(key, (m) => (m ? { ...m, status } : m))

  const act = (
    run: (id: string) => Promise<JsonObject>,
    shown: MoveStatus,
  ) => ({
    mutationFn: async () => {
      const before = queryClient.getQueryData<LabMove>(key)

      show(shown)

      try {
        await run(moveId)
      } catch (cause) {
        if (before) queryClient.setQueryData(key, before)
        throw cause
      }
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
    onError: (cause: unknown) => toast.error(messageOf(cause)),
  })

  const stop = useMutation(act((id) => stopLabMove(client, id), 'stopped'))
  const resume = useMutation(act((id) => resumeLabMove(client, id), 'running'))
  const undo = useMutation(act((id) => undoLabMove(client, id), 'undoing'))

  return { stop, resume, undo }
}
