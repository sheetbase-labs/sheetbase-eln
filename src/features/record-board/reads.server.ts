import { z } from 'zod'

import { RECORD_BOARD_READ_TOOL } from './operations'
import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'

export const recordBoardReadSchema = z.strictObject({
  kind: z
    .string()
    .min(1)
    .max(80)
    .describe(
      'The record kind, such as experiment, report or a record model key.',
    ),
  projectId: z
    .uuid()
    .optional()
    .describe('Only the records of this project (its id).'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe('How many records to list in each status, newest first.'),
})

export function recordBoardReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      RECORD_BOARD_READ_TOOL,
      "Records of one kind grouped by the status they are in: each status of the lab's workflow in order with its category, how many records are there and the most recently updated ones. Use it to answer where records stand, what is in review, what is stuck, or how many are done.",
      recordBoardReadSchema,
    ),
  ]
}

export const isRecordBoardReadTool = (name: string): boolean =>
  name === RECORD_BOARD_READ_TOOL

export async function runRecordBoardReadTool(
  _name: string,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Raw tool input is immediately checked by recordBoardReadSchema before use.
  args: unknown,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  const parsed = recordBoardReadSchema.safeParse(args)

  if (!parsed.success) return { text: invalid(parsed.error), isError: true }

  try {
    const result = await context.client.rpc('record_board', {
      p_kind: parsed.data.kind,
      p_project_id: parsed.data.projectId ?? null,
      p_limit: parsed.data.limit ?? null,
    })

    return { text: JSON.stringify(result), isError: false }
  } catch {
    return {
      text: `${parsed.data.kind} records have no board here: samples, materials and files keep their own states, and the kind must exist in this workspace.`,
      isError: true,
    }
  }
}
