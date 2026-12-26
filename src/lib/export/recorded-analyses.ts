import { z } from 'zod'

import { headlinesOf } from '#/components/notebook/analysis-headlines'
import type { AnalysisResult } from '#/lib/analysis-definition'
import { limitNoteText } from '#/lib/censored-value'
import type { LimitNote } from '#/lib/censored-value'

export const recordedAnalysisList = z.array(
  z.object({
    blockId: z.string(),
    status: z.enum(['computed', 'failed']),
    result: z.custom<AnalysisResult>().nullable(),
    limits: z.array(z.custom<LimitNote>()).catch([]),
    engineVersion: z.string(),
    error: z.string().nullable(),
    addedAfterSubmission: z.boolean(),
  }),
)

type RecordedAnalysisItem = z.infer<typeof recordedAnalysisList>[number]

/** The numbers recorded for a document's sheet analyses, ready to print. */
export function printableAnalyses(items: RecordedAnalysisItem[]) {
  return items.map((item) => ({
    ...item,
    headlines: item.result ? headlinesOf(item.result) : [],
    limitNotes: item.limits.map(limitNoteText),
  }))
}
