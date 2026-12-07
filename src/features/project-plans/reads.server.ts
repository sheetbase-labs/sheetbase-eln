import { z } from 'zod'

import { MILESTONE_TEMPLATE_READ_TOOL } from './operations'
import { invalid, likeValue, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'
import type { ToolArguments } from '../define.server'

export const milestoneTemplateReadSchema = z.strictObject({
  query: z
    .string()
    .max(120)
    .optional()
    .describe('Narrow by template name. Leave it out to list them all.'),
})

export function projectPlansReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      MILESTONE_TEMPLATE_READ_TOOL,
      'Read the workspace’s milestone templates: saved project plans with their phases, and each milestone with its days after the start date, phase, client visibility and conditions. Read one before proposing a change to it.',
      milestoneTemplateReadSchema,
    ),
  ]
}

export const isProjectPlansReadTool = (name: string): boolean =>
  name === MILESTONE_TEMPLATE_READ_TOOL

interface TemplateRow {
  id: string
  name: string
  description: string | null
  version: number
  phases: unknown
  milestones: unknown
  updated_at: string
}

export async function runProjectPlansReadTool(
  _name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  const parsed = milestoneTemplateReadSchema.safeParse(args)

  if (!parsed.success) return { text: invalid(parsed.error), isError: true }

  try {
    const query = parsed.data.query?.trim()
    const filter = query ? `name=ilike.${likeValue(query)}&` : ''

    const rows = await context.client.list<TemplateRow>(
      'milestone_templates',
      `?${filter}select=id,name,description,version,phases,milestones,updated_at&order=name.asc&limit=50`,
    )

    return {
      text: JSON.stringify({
        area: 'milestone_templates',
        items: rows,
        returned: rows.length,
        page: '/settings/lab/milestone-templates',
      }),
      isError: false,
    }
  } catch {
    return { text: 'That could not be read just now.', isError: true }
  }
}
