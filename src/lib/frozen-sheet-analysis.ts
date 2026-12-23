import { z } from 'zod'
import type { JSONType } from 'zod'

import { analysisDefinition } from '#/components/notebook/scientific-payload'
import { analysisEngineVersion } from './analysis-results-record'
import { runAnalysis } from './analysis-definition'
import type { AnalysisDefinition } from './analysis-definition'
import {
  sheetChartColumns,
  sheetChartRows,
  sheetLimitNotes,
} from './chart-sheet-source'
import { safeParseSheetInstanceState } from './sheet-instance'
import type { FrozenSheetEvidence } from './sheet-evidence'
import {
  isPinnedAnalysisBlock,
  pinnedResultToRecord,
} from './pinned-dataset-analysis'
import type { PinnedRead } from './pinned-dataset-analysis'

/**
 * The columns, rows and limit notes of the sheet an analysis reads, exactly as
 * it was frozen at submission. Null when the analysis does not read a sheet,
 * or that sheet was not frozen.
 */
export function frozenSheetData(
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

  return {
    columns: sheetChartColumns(sheet),
    rows: sheetChartRows(sheet),
    limits: sheetLimitNotes(sheet),
  }
}

/**
 * Runs a saved analysis over its frozen sheet. A sheet cannot be pinned as a
 * dataset version, so the server runs this at submission and records the
 * numbers; a review shows those, never a fresh run.
 */
export function runFrozenSheetAnalysis(
  definition: AnalysisDefinition,
  evidence: readonly FrozenSheetEvidence[],
) {
  const data = frozenSheetData(definition, evidence)

  if (!data) return null

  return {
    ...data,
    executed: runAnalysis(definition, data.columns, data.rows),
  }
}

const snapshotBlock = z.looseObject({
  id: z.string(),
  type: z.string(),
  payload: z.looseObject({ definitionSnapshot: z.unknown().optional() }),
})

/** What the server records for one analysis block of a frozen revision. */
export type AnalysisResultToRecord =
  | {
      blockId: string
      status: 'computed'
      result: JSONType
      limits: JSONType
      engineVersion: string
    }
  | {
      blockId: string
      status: 'failed'
      error: string
      limits: JSONType
      engineVersion: string
    }

/**
 * The analysis blocks of a frozen revision that read a notebook sheet and have
 * no recorded numbers yet, worked out from the sheet evidence frozen with it.
 * A block that cannot be worked out is recorded as failed, with the reason, so
 * the review says so plainly instead of looking complete.
 */
export function analysisResultsToRecord(
  blocks: readonly unknown[],
  evidence: readonly FrozenSheetEvidence[],
  recordedBlockIds: ReadonlySet<string>,
  pinned: ReadonlyMap<string, PinnedRead> = new Map(),
): AnalysisResultToRecord[] {
  const engineVersion = analysisEngineVersion()

  return blocks.flatMap((raw) => {
    const block = snapshotBlock.safeParse(raw)

    if (!block.success || block.data.type !== 'analysis') return []

    if (recordedBlockIds.has(block.data.id)) return []

    if (isPinnedAnalysisBlock(block.data)) {
      const record = pinnedResultToRecord(block.data, pinned.get(block.data.id))

      return record ? [record] : []
    }

    const settings = block.data.payload.definitionSnapshot

    if (settings === undefined) return []
    const blockId = block.data.id
    const parsed = analysisDefinition.safeParse(settings)

    const failed = (error: string): AnalysisResultToRecord[] => [
      { blockId, status: 'failed', error, limits: [], engineVersion },
    ]

    if (!parsed.success || parsed.data.kind === 'chart')
      return failed('The saved analysis settings could not be read.')
    const run = runFrozenSheetAnalysis(parsed.data, evidence)

    if (!run) return failed('The frozen sheet is not available for this fit.')
    const limits = z.json().parse(run.limits)

    if (!run.executed.ok)
      return [
        {
          blockId,
          status: 'failed',
          error: `The analysis could not run on the frozen sheet (${run.executed.error.code}).`,
          limits,
          engineVersion,
        },
      ]

    return [
      {
        blockId,
        status: 'computed',
        result: z.json().parse(run.executed.result),
        limits,
        engineVersion,
      },
    ]
  })
}

/**
 * Analysis blocks of a frozen revision that still need their numbers stored:
 * those reading a frozen notebook sheet and those pinned to a dataset version.
 * Cheap, so a reader can ask before it asks the server to work anything out.
 */
export function blocksNeedingNumbers(
  blocks: readonly unknown[],
  recordedBlockIds: ReadonlySet<string>,
): string[] {
  return blocks.flatMap((raw) => {
    const block = snapshotBlock.safeParse(raw)

    if (!block.success || block.data.type !== 'analysis') return []

    if (recordedBlockIds.has(block.data.id)) return []

    return block.data.payload.definitionSnapshot !== undefined ||
      isPinnedAnalysisBlock(block.data)
      ? [block.data.id]
      : []
  })
}
