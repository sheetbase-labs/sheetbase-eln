import { z } from 'zod'

import {
  analysisDefinition,
  frozenAnalysis,
} from '#/components/notebook/scientific-payload'
import { ANALYSIS_METHOD_VERSION, runAnalysis } from './analysis-definition'
import { analysisEngineVersion } from './analysis-results-record'
import type { FrozenAnalysis } from './analysis-block'
import type { DatasetValueFlag } from './dataset-flags'
import type { DatasetRowInput } from './dataset-product'

/** The rows an analysis pinned, as the server read them, or why it could not. */
export type PinnedRead =
  | {
      ok: true
      rows: DatasetRowInput[]
      flags: DatasetValueFlag[]
      totalCount: number
    }
  | { ok: false; error: string }

export interface PinnedTarget {
  blockId: string
  datasetVersionId: string
  rowCount: number
  exclusionPolicy: FrozenAnalysis['exclusionPolicy']
}

export const pinnedSnapshotBlock = z.looseObject({
  id: z.string(),
  type: z.string(),
  payload: z.looseObject({ frozen: z.unknown().optional() }),
})

type SnapshotBlock = z.infer<typeof pinnedSnapshotBlock>

const blockWithFrozen = z.object({
  id: z.string(),
  frozen: frozenAnalysis,
})

/** The pinned analysis of a block, when it carries one that has a statistic. */
function pinnedAnalysisOf(block: SnapshotBlock) {
  if (block.type !== 'analysis') return null

  if (block.payload.frozen == null) return null

  const parsed = blockWithFrozen.safeParse({
    id: block.id,
    frozen: block.payload.frozen,
  })

  if (!parsed.success) return { id: block.id, frozen: null }

  if (parsed.data.frozen.definition.kind === 'chart') return null

  return { id: parsed.data.id, frozen: parsed.data.frozen }
}

/** Analyses pinned to a dataset version that have no recorded numbers yet. */
export function pinnedTargets(
  blocks: readonly unknown[],
  recordedBlockIds: ReadonlySet<string>,
): PinnedTarget[] {
  return blocks.flatMap((raw) => {
    const block = pinnedSnapshotBlock.safeParse(raw)
    const pinned = block.success ? pinnedAnalysisOf(block.data) : null

    if (!pinned?.frozen || recordedBlockIds.has(pinned.id)) return []

    const pin = pinned.frozen.datasetProvenance.at(0)

    if (!pin) return []

    return [
      {
        blockId: pinned.id,
        datasetVersionId: pin.datasetVersionId,
        rowCount: pin.rowCount,
        exclusionPolicy: pinned.frozen.exclusionPolicy,
      },
    ]
  })
}

/** Whether a pinned analysis block is one the server records numbers for. */
export function isPinnedAnalysisBlock(block: SnapshotBlock): boolean {
  return pinnedAnalysisOf(block) !== null
}

/**
 * The server's record for one pinned analysis block: its statistic worked out
 * over the rows the block pinned, or a plain reason it could not be.
 */
export function pinnedResultToRecord(
  block: SnapshotBlock,
  read: PinnedRead | undefined,
) {
  const pinned = pinnedAnalysisOf(block)

  if (!pinned) return null

  const engineVersion = analysisEngineVersion()
  const blockId = pinned.id

  const failed = (error: string) => ({
    blockId,
    status: 'failed' as const,
    error,
    limits: z.json().parse([]),
    engineVersion,
  })

  if (!pinned.frozen)
    return failed('The saved analysis settings could not be read.')

  const frozen = pinned.frozen
  const recordedMethod = frozen.methodVersion

  if (
    recordedMethod !== undefined &&
    recordedMethod !== ANALYSIS_METHOD_VERSION
  )
    return failed(
      `This analysis was taken with method version ${recordedMethod}, and the code is now at ${ANALYSIS_METHOD_VERSION}, so its numbers cannot be reproduced.`,
    )

  if (!read) return failed('The pinned dataset version was not read.')

  if (!read.ok) return failed(read.error)

  if (read.totalCount !== frozen.datasetProvenance[0]?.rowCount)
    return failed(
      'The pinned dataset version no longer holds the rows that were frozen.',
    )

  const definition = analysisDefinition.safeParse(frozen.definition)

  if (!definition.success || definition.data.kind === 'chart')
    return failed('The saved analysis settings could not be read.')

  const columns = frozen.columns.map((c) => ({
    id: c.fieldId,
    label: c.label,
    logicalType: c.logicalType,
    unit: c.unit,
  }))

  const executed = runAnalysis(definition.data, columns, read.rows, read.flags)

  if (!executed.ok)
    return failed(
      `The analysis could not run on the pinned rows (${executed.error.code}).`,
    )

  return {
    blockId,
    status: 'computed' as const,
    result: z.json().parse(executed.result),
    limits: z.json().parse([]),
    engineVersion,
  }
}
