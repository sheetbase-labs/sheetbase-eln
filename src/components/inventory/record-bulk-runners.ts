import { useQueryClient } from '@tanstack/react-query'

import { toast } from '#/components/ui/sonner'
import { undoToast } from '#/lib/undo-toast'
import { t } from '#/copy'
import { bulkArchive, bulkRestore, fetchBulkTargets } from '#/lib/bulk-records'
import type { BulkOutcome, BulkTarget } from '#/lib/bulk-records'
import {
  backgroundTaskKeys,
  startBackgroundTask,
  subjectWord,
} from '#/lib/background-tasks/client'
import type { StartTaskInput } from '#/lib/background-tasks/client'
import { holdRecords } from '#/lib/background-tasks/hold'
import { formatCount } from '#/lib/format-numbers'
import type { JsonValue } from '#/lib/workspace-admin'
import type { DataClient } from '#/lib/data-client'

import type { BulkSelection } from './bulk-selection'

// Shows a change to a small selection on every row at once, runs `save`
// behind it and puts back only the rows the server refused. `save` gets the
// version of each row as the person saw it. A list passes one of these
// (built by useBulkInstant) when its rows are on the shared save path.
export type BulkRun = (
  keys: readonly string[],
  save: (versions: ReadonlyMap<string, number>) => Promise<BulkOutcome>,
) => Promise<BulkOutcome>

export interface BulkInstant {
  archive: BulkRun
  restore: BulkRun
  move?: (location: string) => BulkRun
}

export type ActionName = 'archive' | 'restore' | 'move' | 'assign' | 'field'

// What the bulk bar does with a selection: queue it for the worker, run a
// small one at once, and tell the person how it went.
export function useBulkRunners({
  selection,
  client,
  closeDialog,
  onChanged,
}: {
  selection: BulkSelection
  client: DataClient
  closeDialog: () => void
  onChanged: () => void
}) {
  const queryClient = useQueryClient()

  const queue = async (
    action: StartTaskInput['kind'],
    targets: readonly BulkTarget[],
    params: Record<string, JsonValue> = {},
  ): Promise<BulkOutcome> => {
    const kinds = new Set(targets.map((target) => target.kind))
    const subject = kinds.size === 1 ? [...kinds][0] : 'record'

    const started = await startBackgroundTask(client, {
      kind: action,
      items: targets.map((target) => ({
        id: target.id,
        version: target.metadataVersion,
      })),
      params,
      subject,
    })

    // Archived and restored records leave this list now; the worker catches up.
    if (action === 'archive' || action === 'restore') {
      holdRecords(
        started.id,
        targets.map((target) => target.id),
      )
    }

    void queryClient.invalidateQueries({ queryKey: backgroundTaskKeys.all })

    return {
      doneIds: [],
      done: [],
      failed: [],
      queued: { taskId: started.id, count: targets.length, subject },
    }
  }

  // A small selection: show the change at once and run the server work behind
  // it, when the list supports that. Anything else waits for the server.
  const runSmall = async (
    runner: BulkRun | undefined,
    change: (targets: readonly BulkTarget[]) => Promise<BulkOutcome>,
  ): Promise<BulkOutcome> => {
    if (!runner) return change(await fetchBulkTargets(client, selection.ids))

    closeDialog()

    return runner(selection.ids, async (versions) => {
      const fetched = await fetchBulkTargets(client, selection.ids)

      return change(
        fetched.map((target) => ({
          ...target,
          metadataVersion: versions.get(target.id) ?? target.metadataVersion,
        })),
      )
    })
  }

  const report = (action: ActionName, outcome: BulkOutcome) => {
    if (outcome.queued) {
      toast(
        t('backgroundTasks.toast.started', {
          count: formatCount(outcome.queued.count),
          subject: subjectWord(outcome.queued.subject, outcome.queued.count),
        }),
        { description: t('backgroundTasks.toast.startedBody') },
      )
      selection.clear()
      closeDialog()

      return
    }

    if (outcome.failed.length === 0) {
      const message = t(`library.bulk.done.${action}`, {
        count: outcome.done.length,
      })

      if (action === 'archive' || action === 'restore') {
        undoToast(
          message,
          async () => {
            const targets = await fetchBulkTargets(client, outcome.doneIds)

            const undone = await (action === 'archive'
              ? bulkRestore(client, targets)
              : bulkArchive(client, targets))

            if (undone.failed.length > 0) {
              throw new Error(undone.failed[0].message)
            }
          },
          onChanged,
        )
      } else {
        toast(message)
      }
    } else {
      const first = outcome.failed[0]
      toast.error(
        t('library.bulk.partial', {
          done: outcome.done.length,
          total: outcome.done.length + outcome.failed.length,
        }),
        {
          description: `${outcome.failed
            .slice(0, 3)
            .map((failure) => failure.identifier)
            .join(
              ', ',
            )}${outcome.failed.length > 3 ? '…' : ''}: ${first.message}`,
        },
      )
    }

    selection.replace(outcome.failed.map((failure) => failure.id))
    closeDialog()
    onChanged()
  }

  return { queue, runSmall, report }
}
