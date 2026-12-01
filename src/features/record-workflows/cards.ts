import { z } from 'zod'

import { RECORD_MOVE_TOOL } from './operations'

/**
 * Moving a record from the assistant: a card, like every write. Nothing
 * happens until the person presses its button, which calls `move_record` in
 * their own session, so the workflow's rules and their own access apply.
 */

export type RecordWorkflowProposeToolName = typeof RECORD_MOVE_TOOL

export const proposeMoveRecordSchema = z.strictObject({
  title: z.string().min(1).max(120),
  summary: z.string().min(1).max(400),
  record: z
    .string()
    .min(1)
    .max(200)
    .describe('The record, by its ID or name.'),
  status: z
    .string()
    .min(1)
    .max(80)
    .describe(
      "The status to move to, by the lab's word for it (such as In review) or its key.",
    ),
  reason: z
    .string()
    .min(1)
    .max(2000)
    .optional()
    .describe(
      'Why, in a sentence. Needed to move a record back to an earlier category.',
    ),
})

export type RecordWorkflowAction = {
  kind: 'record_workflow.move'
  recordId: string
  status: string
  expectedMetadataVersion: number
  reason: string | null
}

export function isRecordWorkflowAction(action: {
  kind: string
}): action is RecordWorkflowAction {
  return action.kind === 'record_workflow.move'
}
