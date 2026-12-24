import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import type { DataClient } from '#/lib/data-client'
import { getLabMove, isMoveBusy, openLabMoves } from '#/lib/move-in/client'

import {
  backgroundTaskKeys,
  fetchBackgroundTasks,
  isOpen,
  taskTitle,
} from './client'
import type { BackgroundTask } from './client'
import { heldTaskIds, releaseRecords } from './hold'

const BUSY_POLL_MS = 2_000
const QUIET_POLL_MS = 60_000

export function useBackgroundTasks(client: DataClient) {
  const queryClient = useQueryClient()
  const seen = useRef(new Map<string, BackgroundTask['state']>())
  const startedAt = useRef(new Map<string, number>())

  const query = useQuery({
    queryKey: backgroundTaskKeys.list(),
    queryFn: () => fetchBackgroundTasks(client),
    refetchInterval: (state) =>
      (state.state.data ?? []).some(isOpen) || heldTaskIds().length > 0
        ? BUSY_POLL_MS
        : QUIET_POLL_MS,
    staleTime: 1_000,
    retry: false,
  })

  const tasks = query.data

  useEffect(() => {
    if (!tasks) return

    for (const task of tasks) {
      if (isOpen(task) && !startedAt.current.has(task.id)) {
        startedAt.current.set(task.id, Date.now())
      }

      const before = seen.current.get(task.id)

      seen.current.set(task.id, task.state)

      // Only a task seen running in this tab speaks up when it ends, so
      // opening the app doesn't replay yesterday's.
      if (before === undefined || !isOpen({ state: before }) || isOpen(task)) {
        continue
      }

      releaseRecords(task.id)
      // A finished change may have moved records on any list, so every
      // screen's data is checked again, once.
      void queryClient.invalidateQueries({
        predicate: (q) => q.queryKey[0] !== backgroundTaskKeys.all[0],
      })

      const title = taskTitle(task)

      if (task.state === 'stopped') {
        toast(t('backgroundTasks.toast.stopped', { title }))
      } else if (task.kind === 'export_project') {
        if (task.result?.error) toast.error(task.result.error)
        else toast(t('backgroundTasks.toast.exportReady', { title }))
      } else if (task.failed > 0) {
        toast.error(
          t('backgroundTasks.toast.finishedFailed', {
            title,
            failed: task.failed,
          }),
        )
      } else {
        toast(t('backgroundTasks.toast.finished', { title }))
      }
    }
  }, [tasks, queryClient])

  const moves = useQuery({
    queryKey: ['lab-moves', 'tray'],
    queryFn: async () =>
      Promise.all(
        (await openLabMoves(client)).map((open) => getLabMove(client, open.id)),
      ),
    refetchInterval: (state) =>
      (state.state.data ?? []).some(isMoveBusy) ? BUSY_POLL_MS : QUIET_POLL_MS,
    staleTime: 1_000,
    retry: false,
  })

  return {
    query,
    tasks: tasks ?? [],
    moves: moves.data ?? [],
    startedAt: startedAt.current,
  }
}
