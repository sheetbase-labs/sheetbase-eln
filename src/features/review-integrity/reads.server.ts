import { z } from 'zod'

import { REVIEW_MOVED_TOOL } from './operations'
import { toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'
import type { ToolArguments } from '../define.server'

const movedSchema = z.strictObject({})

export function reviewMovedReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      REVIEW_MOVED_TOOL,
      'List reviewed notebooks (waiting for a decision, or approved) whose live content no longer matches the version that was submitted, and which parts differ. Admin only. Changes nothing.',
      movedSchema,
    ),
  ]
}

export const isReviewMovedReadTool = (name: string): boolean =>
  name === REVIEW_MOVED_TOOL

export async function runReviewMovedReadTool(
  _name: string,
  _args: ToolArguments,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  try {
    const found = await context.client.rpc<unknown>(
      'reviewed_records_that_moved',
      {},
    )

    return { text: JSON.stringify(found), isError: false }
  } catch {
    return {
      text: 'That check needs a workspace admin, or could not run just now.',
      isError: true,
    }
  }
}
