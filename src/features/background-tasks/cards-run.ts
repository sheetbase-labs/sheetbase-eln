import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import type { BackgroundTaskAction } from './cards'

const started = z.object({ id: z.string(), total: z.number() })

export async function runBackgroundTaskAction(
  client: DataClient,
  action: BackgroundTaskAction,
): Promise<FeatureActionResult | undefined> {
  if (
    action.kind === 'background_task.start' &&
    action.taskKind === 'export_project'
  ) {
    const reply = started.parse(
      await client.rpc('start_background_export', {
        p_project_id: action.params.project_id,
      }),
    )

    return {
      note: `Exporting ${reply.total} experiment(s) in the background. The file is in the bell when it's ready.`,
    }
  }

  if (action.kind === 'background_task.start') {
    const reply = started.parse(
      await client.rpc('start_background_task', {
        p_kind: action.taskKind,
        p_items: action.items,
        p_params: action.params,
        p_subject: action.subject,
      }),
    )

    return {
      note: `Working on ${reply.total} record(s) in the background. Progress is in the bell.`,
    }
  }

  if (action.kind === 'background_task.stop') {
    await client.rpc('stop_background_task', { p_task_id: action.taskId })

    return {
      note: 'Stopped after the batch it was on. What was done stays done.',
    }
  }

  const rpc =
    action.kind === 'background_task.undo'
      ? 'undo_background_task'
      : 'retry_background_task'

  const reply = started.parse(
    await client.rpc(rpc, { p_task_id: action.taskId }),
  )

  return {
    note: `${action.kind === 'background_task.undo' ? 'Putting back' : 'Trying again'} ${reply.total} record(s) in the background.`,
  }
}
