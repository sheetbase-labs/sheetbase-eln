import { z } from 'zod'

import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { readFieldMeanings } from '#/lib/field-meaning'

import type { ToolArguments } from '../define.server'
import { FIELD_MEANING_READ_TOOL, TERM_LISTS_READ_TOOL } from './operations'

export const termListsReadSchema = z.strictObject({
  includeArchived: z.boolean().optional(),
})

export const fieldMeaningReadSchema = z.strictObject({
  field: z
    .string()
    .max(120)
    .optional()
    .describe('Only fields whose name or key contains this.'),
  source: z
    .string()
    .max(120)
    .optional()
    .describe('Only fields of this model, dataset schema or sheet, by name.'),
})

export function termListReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      TERM_LISTS_READ_TOOL,
      'Read the shared term lists (species, tissue, cell line …) with their terms and the public ontology term each one stands for.',
      termListsReadSchema,
    ),
    toolDef(
      FIELD_MEANING_READ_TOOL,
      'Read what fields mean: each field’s description, unit (with its UCUM code), shared list, choices and linked public terms. Use it to answer which fields lack a unit or a description, or where a unit is only part of a name.',
      fieldMeaningReadSchema,
    ),
  ]
}

export const isTermListReadTool = (name: string): boolean =>
  name === TERM_LISTS_READ_TOOL || name === FIELD_MEANING_READ_TOOL

const MAX_FIELDS = 120

export async function runTermListReadTool(
  name: string,

  args: ToolArguments,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  try {
    if (name === TERM_LISTS_READ_TOOL) {
      const parsed = termListsReadSchema.safeParse(args)

      if (!parsed.success) return { text: invalid(parsed.error), isError: true }

      const lists = await context.client.rpc('list_term_lists', {
        p_workspace_id: context.workspaceId,
        p_include_archived: parsed.data.includeArchived ?? false,
      })

      return {
        text: JSON.stringify({ lists, page: '/settings/lab/term-lists' }),
        isError: false,
      }
    }

    const parsed = fieldMeaningReadSchema.safeParse(args)

    if (!parsed.success) return { text: invalid(parsed.error), isError: true }
    const field = parsed.data.field?.toLowerCase()
    const source = parsed.data.source?.toLowerCase()
    const all = await readFieldMeanings(context.client, context.workspaceId)

    const matching = all.filter(
      (item) =>
        (!field ||
          item.label.toLowerCase().includes(field) ||
          item.fieldKey.toLowerCase().includes(field)) &&
        (!source || item.sourceLabel.toLowerCase().includes(source)),
    )

    return {
      text: JSON.stringify({
        total: matching.length,
        fields: matching.slice(0, MAX_FIELDS),
        truncated: matching.length > MAX_FIELDS,
      }),
      isError: false,
    }
  } catch {
    return { text: 'That could not be read just now.', isError: true }
  }
}
