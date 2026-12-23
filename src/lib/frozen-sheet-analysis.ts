import { runAnalysis } from './analysis-definition'
import type { AnalysisDefinition } from './analysis-definition'
import {
  sheetChartColumns,
  sheetChartRows,
  sheetLimitNotes,
} from './chart-sheet-source'
import { safeParseSheetInstanceState } from './sheet-instance'
import type { FrozenSheetEvidence } from './sheet-evidence'

/**
 * Runs a saved analysis over the sheet exactly as it was frozen at submission.
 * A sheet cannot be pinned as a dataset version, so the review computes the
 * numbers from the frozen sheet and the settings saved with the block. Returns
 * null when the analysis does not read a sheet, or that sheet was not frozen.
 */
export function runFrozenSheetAnalysis(
  definition: AnalysisDefinition,
  evidence: readonly FrozenSheetEvidence[],
) {
  const ref = definition.datasets.at(0)

  if (ref?.sourceKind !== 'sheet') return null

  const frozen = evidence.find((item) => item.instanceId === ref.datasetId)

  if (!frozen) return null

  const parsed = safeParseSheetInstanceState(frozen.instanceState)

  if (!parsed.success) return null

  const sheet = { state: parsed.data }
  const columns = sheetChartColumns(sheet)
  const rows = sheetChartRows(sheet)

  return {
    columns,
    rows,
    limits: sheetLimitNotes(sheet),
    executed: runAnalysis(definition, columns, rows),
  }
}
