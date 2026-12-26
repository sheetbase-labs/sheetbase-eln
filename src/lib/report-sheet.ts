import { frozenSheetGridFromEvidence } from '#/lib/frozen-sheet-grid'
import type { FrozenSheetGrid } from '#/lib/frozen-sheet-grid'
import type { ReportSection } from '#/lib/reports'
import { sheetEvidenceFromEnvelope } from '#/lib/sheet-evidence'

/** The table a sheet section shows, as it was submitted. */
export function frozenSheetOf(section: ReportSection): FrozenSheetGrid | null {
  const evidence = sheetEvidenceFromEnvelope({
    sheetEvidence: [section.frozenPayload.sheet],
  })
    .values()
    .next().value

  if (!evidence) return null
  const grid = frozenSheetGridFromEvidence(evidence)

  return grid.columns.length > 0 ? grid : null
}
