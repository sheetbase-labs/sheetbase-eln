import { z } from 'zod'

import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { dataCheckReportSchema } from '#/lib/data-check'
import type { ToolArguments } from '../define.server'
import { DATA_CHECK_REPORT_TOOL } from './operations'

export const dataCheckReportArgs = z.strictObject({
  includeDismissed: z
    .boolean()
    .optional()
    .describe('Also list the findings someone chose to leave as they are.'),
})

export function dataCheckReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      DATA_CHECK_REPORT_TOOL,
      'Check the lab’s record fields for good data practice: a unit written only in a number field’s name (IC50 (nM)), and fields that never say what they mean. Returns each finding with the fix and what it would write, and how many numbers have a unit and how many fields have a description. Use it to answer "is our setup good for data?" and before proposing a fix.',
      dataCheckReportArgs,
    ),
  ]
}

export const isDataCheckReadTool = (name: string): boolean =>
  name === DATA_CHECK_REPORT_TOOL

export async function runDataCheckReadTool(
  _name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<{ text: string; isError: boolean }> {
  const parsed = dataCheckReportArgs.safeParse(args)

  if (!parsed.success) return { text: invalid(parsed.error), isError: true }

  try {
    const report = dataCheckReportSchema.parse(
      await context.client.rpc('data_check_report', {}),
    )

    const findings = report.findings.filter(
      (finding) => parsed.data.includeDismissed || !finding.dismissed,
    )

    return {
      text: JSON.stringify({
        open: report.open,
        waitingInDraft: report.in_draft,
        dismissed: report.dismissed,
        summary: report.summary,
        findings: findings.map((finding) => ({
          check: finding.check,
          recordType: finding.model_name,
          field: finding.field_label,
          problem: finding.message,
          fixWouldSet: finding.suggestion,
          knownUnit: finding.known_unit,
          waitingInDraftVersion: finding.draft_version,
          dismissed: finding.dismissed,
        })),
      }),
      isError: false,
    }
  } catch {
    return { text: 'The data check could not be read.', isError: true }
  }
}
