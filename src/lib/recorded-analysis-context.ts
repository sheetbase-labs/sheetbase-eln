import { createContext } from 'react'

import type { RecordedAnalysis } from './analysis-results-record'

/**
 * The numbers recorded for a frozen revision's analyses. A review provides
 * them so every analysis in it shows what was stored, never a fresh run.
 */
export interface RecordedAnalyses {
  results: ReadonlyMap<string, RecordedAnalysis>
  failed: boolean
}

export const RecordedAnalysesContext = createContext<RecordedAnalyses | null>(
  null,
)
