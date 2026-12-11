import { z } from 'zod'

import { STUDY_RESULTS_READ_TOOL } from './operations'
import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { recordPath } from '#/lib/navigation'
import { recordResultsSummary } from '#/lib/record-results'
import type { StudyResults } from '#/lib/record-results'
import type { ToolArguments } from '../define.server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const studyResultsReadSchema = z.strictObject({
  study: z
    .string()
    .min(1)
    .max(200)
    .describe('The study: its identifier, such as STD-0001, or its title.'),
  includeSnapshots: z
    .boolean()
    .optional()
    .describe('Also include the rows kept in dataset snapshots.'),
  limit: z.number().int().min(1).max(100).optional(),
})

export function studyReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      STUDY_RESULTS_READ_TOOL,
      'Read every result of a study: the dataset results of all its experiments, with how many each experiment has and which experiment each row came from. Use it for "what did the study find", "how many results does STD-0001 have" or "which experiment has no results yet".',
      studyResultsReadSchema,
    ),
  ]
}

export const isStudyReadTool = (name: string): boolean =>
  name === STUDY_RESULTS_READ_TOOL

export async function runStudyReadTool(
  _name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  const parsed = studyResultsReadSchema.safeParse(args)

  if (!parsed.success) return { text: invalid(parsed.error), isError: true }

  const { client } = context
  const ref = parsed.data.study.trim()

  try {
    const filter = UUID.test(ref)
      ? `id=eq.${encodeURIComponent(ref)}`
      : `or=(identifier.ilike.${encodeURIComponent(ref)},title.ilike.*${encodeURIComponent(ref.replaceAll('*', ''))}*)`

    const found = await client.list<{
      id: string
      identifier: string
      title: string
    }>(
      'records',
      `?kind=eq.study&deleted_at=is.null&${filter}&select=id,identifier,title&limit=6`,
    )

    if (found.length === 0)
      return { text: `No study found for ${ref}.`, isError: true }

    const exact = found.find(
      (row) => row.identifier.toLowerCase() === ref.toLowerCase(),
    )

    if (!exact && found.length > 1)
      return {
        text: `Several studies match ${ref}: ${found.map((row) => `${row.identifier} ${row.title}`).join('; ')}. Ask which one.`,
        isError: true,
      }

    const study = exact ?? found[0]

    const results = await client.rpc<StudyResults>('study_results', {
      p_study_record_id: study.id,
      p_include_snapshots: parsed.data.includeSnapshots ?? false,
      p_limit: parsed.data.limit ?? 50,
    })

    return {
      text: JSON.stringify({
        study: study.identifier,
        title: study.title,
        experiments: results.experiments.map((experiment) => ({
          experiment: experiment.identifier,
          title: experiment.title,
          status: experiment.status,
          results: experiment.total,
        })),
        ...recordResultsSummary(results),
        page: recordPath(study.id),
      }),
      isError: false,
    }
  } catch {
    return { text: 'Those results could not be read just now.', isError: true }
  }
}
