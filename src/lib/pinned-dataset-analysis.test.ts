import { describe, expect, it } from 'vitest'

import { ANALYSIS_DEFINITION_VERSION } from './analysis-definition'
import {
  analysisResultsToRecord,
  blocksNeedingNumbers,
} from './frozen-sheet-analysis'
import { pinnedTargets } from './pinned-dataset-analysis'
import type { PinnedRead } from './pinned-dataset-analysis'

const DATASET = '0198d970-e266-4000-8000-000000000001'
const VERSION = '0198d970-e266-4000-8000-000000000010'
const BLOCK = '0198d970-e266-4000-8000-0000000000b1'
const Y = 'field-y'
const G = 'field-g'

const ROWS = [
  { [Y]: 1, [G]: 'a' },
  { [Y]: 3, [G]: 'a' },
  { [Y]: 5, [G]: 'b' },
  { [Y]: 7, [G]: 'b' },
]

function block(methodVersion?: number) {
  return {
    id: BLOCK,
    type: 'analysis',
    payload: {
      frozen: {
        revisionId: null,
        frozenAt: '2026-01-01T00:00:00.000Z',
        frozenByUserId: 'u',
        definition: {
          definitionVersion: ANALYSIS_DEFINITION_VERSION,
          kind: 'descriptive',
          datasets: [{ datasetId: DATASET }],
          value: { fieldId: Y },
          group: { fieldId: G },
        },
        definitionName: null,
        definitionVersion: 1,
        methodVersion,
        columns: [
          { fieldId: Y, label: 'Signal', logicalType: 'decimal' },
          { fieldId: G, label: 'Condition', logicalType: 'text' },
        ],
        datasetProvenance: [
          {
            datasetId: DATASET,
            datasetVersionId: VERSION,
            schemaVersionNumber: 1,
            sourceDatasetRevision: 3,
            rowCount: ROWS.length,
            checksum: 'abc123',
          },
        ],
      },
    },
  }
}

const read: PinnedRead = {
  ok: true,
  rows: ROWS,
  flags: [],
  totalCount: ROWS.length,
}

function record(b: ReturnType<typeof block>, pinned: PinnedRead | undefined) {
  return analysisResultsToRecord(
    [b],
    [],
    new Set(),
    pinned ? new Map([[BLOCK, pinned]]) : new Map(),
  )
}

describe('numbers for analyses pinned to a dataset version', () => {
  it('works the statistic out over the pinned rows', () => {
    const [item] = record(block(1), read)

    expect(item).toMatchObject({ blockId: BLOCK, status: 'computed' })
    expect(JSON.stringify(item)).toContain('"mean":6')
  })

  it('asks for the pinned rows of a block with no numbers yet, and of no other', () => {
    expect(pinnedTargets([block(1)], new Set())).toEqual([
      {
        blockId: BLOCK,
        datasetVersionId: VERSION,
        rowCount: ROWS.length,
        exclusionPolicy: undefined,
      },
    ])
    expect(pinnedTargets([block(1)], new Set([BLOCK]))).toEqual([])
    expect(blocksNeedingNumbers([block(1)], new Set())).toEqual([BLOCK])
    expect(blocksNeedingNumbers([block(1)], new Set([BLOCK]))).toEqual([])
  })

  it('records a plain failure when the pinned rows could not be read', () => {
    expect(
      record(block(1), {
        ok: false,
        error: 'The pinned dataset version could not be read.',
      }),
    ).toEqual([
      expect.objectContaining({
        status: 'failed',
        error: 'The pinned dataset version could not be read.',
      }),
    ])
  })

  it('records a failure when the pinned version no longer holds the frozen rows', () => {
    expect(record(block(1), { ...read, totalCount: 3 })).toEqual([
      expect.objectContaining({ status: 'failed' }),
    ])
  })

  it('says so when it was taken with a method the code has since left behind', () => {
    const [item] = record(block(0), read)

    expect(item).toMatchObject({ status: 'failed' })
    expect(JSON.stringify(item)).toContain('cannot be reproduced')
  })
})
