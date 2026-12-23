import { z } from 'zod'

import { ANALYSIS_METHOD_VERSION } from './analysis-definition'
import type { AnalysisResult } from './analysis-definition'
import { CURVE_FIT_VERSION } from './curve-fit'
import type { LimitNote } from './censored-value'

/** What made the recorded numbers: the analysis method and the fitting code. */
export function analysisEngineVersion(): string {
  return `method ${ANALYSIS_METHOD_VERSION}, curve fit ${CURVE_FIT_VERSION}`
}

const KINDS = [
  'descriptive',
  'regression',
  'curve',
  'comparison',
  'survival',
] as const

const analysisResultValue = z.custom<AnalysisResult>(
  (value) => z.looseObject({ kind: z.enum(KINDS) }).safeParse(value).success,
)

const limitNoteValue = z.custom<LimitNote>(
  (value) =>
    z.looseObject({ column: z.string(), censored: z.number() }).safeParse(value)
      .success,
)

/** One row of `revision_analysis_results`, as the API returns it. */
export const recordedAnalysisWire = z.object({
  block_id: z.string(),
  status: z.enum(['computed', 'failed']),
  result: analysisResultValue.nullable(),
  limits: z.array(limitNoteValue),
  engine_version: z.string(),
  error: z.string().nullable(),
  added_after_submission: z.boolean(),
  created_at: z.string(),
})

export type RecordedAnalysis = z.output<typeof recordedAnalysisWire>

/** Asks the server to record the numbers of a revision's sheet analyses. */
export async function requestAnalysisRecording(
  revisionId: string,
): Promise<boolean> {
  const response = await fetch('/api/revision-analysis-results', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ revisionId }),
  })

  return response.ok
}
