import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'

import type { FeatureActionResult } from '../define'
import type { LabMoveAction } from './cards'

const PAGE = '/settings/lab/move-in'

const undoReply = z.object({ items: z.number() })

export async function runLabMoveAction(
  client: DataClient,
  action: LabMoveAction,
): Promise<FeatureActionResult | undefined> {
  if (action.kind === 'lab_move.start') {
    await client.rpc('start_lab_move', { p_move_id: action.moveId })

    return {
      openHref: PAGE,
      note: 'The move is running in the background. The lab can keep working.',
    }
  }

  if (action.kind === 'lab_move.stop') {
    await client.rpc('stop_lab_move', { p_move_id: action.moveId })

    return {
      openHref: PAGE,
      note: 'The move stops after the batch it is on. What was saved stays.',
    }
  }

  const reply = undoReply.parse(
    await client.rpc('undo_lab_move', { p_move_id: action.moveId }),
  )

  return {
    openHref: PAGE,
    note: `Undoing ${reply.items} item(s) in the background. Anything people changed or used since is kept.`,
  }
}
