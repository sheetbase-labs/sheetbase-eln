import { createContext } from 'react'

import type { RecordedAnalysis } from './analysis-results-record'

/**
 * The numbers recorded for a frozen revision's analyses. A review provides
 * them so every analysis in it shows what was stored, never a fresh run.
 */
export interface RecordedAnalyses {
  results: ReadonlyMap<string, RecordedAnalysis>
  failed: boolean
  /**
   * The analysis blocks the server records numbers for. A block outside it,
   * such as a chart, still works its figures out live. Left out, every block
   * counts.
   */
  covers?: ReadonlySet<string>
}

export const RecordedAnalysesContext = createContext<RecordedAnalyses | null>(
  null,
)

/** What to show for a block: the stored numbers, or null to work them out live. */
export function storedNumbersFor(
  recorded: RecordedAnalyses | null,
  blockId: string | undefined,
) {
  if (!recorded) return null

  if (recorded.covers && (!blockId || !recorded.covers.has(blockId)))
    return null

  return {
    recorded: blockId ? recorded.results.get(blockId) : undefined,
    failed: recorded.failed,
  }
}
