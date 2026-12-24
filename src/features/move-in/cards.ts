import { z } from 'zod'

import type {
  LAB_MOVE_START_TOOL,
  LAB_MOVE_STOP_TOOL,
  LAB_MOVE_UNDO_TOOL,
} from './operations'

export type LabMoveProposeToolName =
  | typeof LAB_MOVE_START_TOOL
  | typeof LAB_MOVE_STOP_TOOL
  | typeof LAB_MOVE_UNDO_TOOL

const MOVE_REF = z
  .string()
  .uuid()
  .optional()
  .describe('The move. Leave out for the latest one.')

export const proposeLabMoveSchema = z.strictObject({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
  move: MOVE_REF,
})

export const readLabMoveSchema = z.strictObject({ move: MOVE_REF })

export type LabMoveAction = {
  kind: 'lab_move.start' | 'lab_move.stop' | 'lab_move.undo'
  moveId: string
}

export function isLabMoveAction(action: {
  kind: string
}): action is LabMoveAction {
  return (
    action.kind === 'lab_move.start' ||
    action.kind === 'lab_move.stop' ||
    action.kind === 'lab_move.undo'
  )
}
