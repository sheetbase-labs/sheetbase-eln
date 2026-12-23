import { z } from 'zod'

import { recordedAnalysisWire } from '#/lib/analysis-results-record'
import type { RecordedAnalysis } from '#/lib/analysis-results-record'
import { analysisResultsToRecord } from '#/lib/frozen-sheet-analysis'
import type { CurveDefinition } from '#/lib/analysis-definition'
import type { FrozenSheetEvidence } from '#/lib/sheet-evidence'

const SHEET = '0198d970-e266-4000-8000-000000000300'
const DOSE = '0198d970-e266-4000-8000-000000000301'
const RESPONSE = '0198d970-e266-4000-8000-000000000302'

// Puromycin treated cells (R `datasets::Puromycin`): Vmax 212.68, Km 0.06412.
const POINTS: [string, string][] = [
  ['0.02', '76'],
  ['0.02', '47'],
  ['0.06', '97'],
  ['0.06', '107'],
  ['0.11', '123'],
  ['0.11', '139'],
  ['0.22', '159'],
  ['0.22', '152'],
  ['0.56', '191'],
  ['0.56', '201'],
  ['1.10', '207'],
  ['1.10', '200'],
]

function field(fieldId: string, key: string, label: string) {
  return {
    fieldId,
    key,
    label,
    description: null,
    logicalType: 'decimal',
    nullable: true,
    defaultValue: null,
    cardinality: 'one',
    quantity: null,
    validation: {},
    category: null,
    relationship: null,
    computation: { mode: 'stored' },
    lifecycle: 'active',
  }
}

/** A sheet of 12 rate readings, frozen as the review receives it. */
export const frozenFitEvidence: FrozenSheetEvidence[] = [
  {
    blockId: '0198d970-e266-4000-8000-000000000303',
    instanceId: SHEET,
    instanceRevision: 1,
    sourceDefinitionVersionId: null,
    instanceState: z.record(z.string(), z.json()).parse({
      bindings: [],
      localFields: [
        field(DOSE, 'concentration', 'Concentration'),
        field(RESPONSE, 'rate', 'Rate'),
      ],
      localValues: Object.fromEntries(
        POINTS.map(([dose, rate], index) => [
          `0198d970-e266-4000-8000-0000000004${String(index).padStart(2, '0')}`,
          { [DOSE]: dose, [RESPONSE]: rate },
        ]),
      ),
      calculationOverrides: {},
      presentation: {
        columnOrder: [],
        hiddenColumnIds: [],
        columnWidths: {},
        frozenColumnCount: 0,
        density: 'standard',
        filters: [],
        sorts: [],
      },
      provenance: { createdFrom: 'ad_hoc' },
    }),
    datasetBindings: [],
  },
]

/** The Michaelis–Menten fit saved with the block that reads that sheet. */
export const frozenFitDefinition: CurveDefinition = {
  definitionVersion: 1,
  kind: 'curve',
  datasets: [{ datasetId: SHEET, sourceKind: 'sheet' }],
  dose: { fieldId: DOSE },
  response: { fieldId: RESPONSE },
  model: 'michaelis_menten',
  label: null,
  group: null,
}

/** The numbers the server records for that block at submission. */
export function recordedFit(
  overrides: Partial<RecordedAnalysis> = {},
  evidence: FrozenSheetEvidence[] = frozenFitEvidence,
): RecordedAnalysis {
  const [item] = analysisResultsToRecord(
    [
      {
        id: 'block-1',
        type: 'analysis',
        payload: { definitionSnapshot: frozenFitDefinition },
      },
    ],
    evidence,
    new Set(),
  )

  return recordedAnalysisWire.parse({
    block_id: item.blockId,
    status: item.status,
    result: item.status === 'computed' ? item.result : null,
    limits: item.limits,
    engine_version: item.engineVersion,
    error: item.status === 'failed' ? item.error : null,
    added_after_submission: false,
    created_at: '2026-12-23T10:00:00Z',
    ...overrides,
  })
}
