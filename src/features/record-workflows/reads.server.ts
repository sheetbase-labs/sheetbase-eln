import { z } from 'zod'

import { RECORD_WORKFLOW_READ_TOOL } from './operations'
import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'

export const recordWorkflowReadSchema = z.strictObject({
  kind: z
    .string()
    .min(1)
    .max(80)
    .describe(
      'The record kind, such as experiment, report or a record model key.',
    ),
})

export function recordWorkflowReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      RECORD_WORKFLOW_READ_TOOL,
      "The statuses a kind of record moves through in this lab, in order, each with the lab's word for it and its category (not started, active, in review, done, cancelled), and the rules before a record is done: whether it needs a review or an electronic signature. Use it to explain what a status means or what it takes to finish a record.",
      recordWorkflowReadSchema,
    ),
  ]
}

export const isRecordWorkflowReadTool = (name: string): boolean =>
  name === RECORD_WORKFLOW_READ_TOOL

export async function runRecordWorkflowReadTool(
  _name: string,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Raw tool input is immediately checked by recordWorkflowReadSchema before use.
  args: unknown,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  const parsed = recordWorkflowReadSchema.safeParse(args)

  if (!parsed.success) return { text: invalid(parsed.error), isError: true }

  try {
    const result = await context.client.rpc('record_workflow', {
      p_kind: parsed.data.kind,
    })

    return { text: JSON.stringify(result), isError: false }
  } catch {
    return {
      text: `${parsed.data.kind} records have no workflow here: samples, materials and files keep their own states, and the kind must exist in this workspace.`,
      isError: true,
    }
  }
}
