import { describe, expect, it, vi } from 'vitest'

import { dataClientTestDouble } from '#/lib/data-client-test-support'
import {
  evidenceUpdate,
  fetchProjectEvidence,
  quotedRecordIds,
} from './report-evidence'
import type { EvidenceRecord } from './report-evidence'
import type { ReportSection, ReportSectionSourceRef } from './reports'

const section = (sourceRef: ReportSectionSourceRef): ReportSection => ({
  id: 's',
  position: 1,
  title: 'Flux',
  description: null,
  sectionType: 'table',
  sourceType: 'table_block',
  sourceRevisionId: 'rev-1',
  sourceRef,
  frozenPayload: {},
  validationStatus: 'valid',
  validationDetail: {},
  content: null,
  version: 1,
})

const quoted = { recordId: 'e1', blockId: 'b1', revisionVersion: 1 }

const compared = (recordId: string, revisionVersion: number) => ({
  recordId,
  revisionId: `${recordId}-${revisionVersion}`,
  recordIdentifier: recordId.toUpperCase(),
  revisionVersion,
})

const latest = (version: number, blockId = 'b1') =>
  new Map<string, EvidenceRecord>([
    [
      'e1',
      {
        id: 'e1',
        identifier: 'EXP-1',
        title: 'Loads',
        kind: 'experiment',
        status: 'approved',
        revisionId: `rev-${version}`,
        version,
        submittedAt: '2026-12-01T09:00:00Z',
        items: [
          {
            blockId,
            type: 'sheet',
            label: 'Flux',
            detail: '',
            block: {
              id: blockId,
              recordId: 'e1',
              type: 'sheet',
              payload: {},
              payloadSchemaVersion: 1,
              order: 0,
              version: 1,
            },
          },
        ],
      },
    ],
  ])

describe('evidenceUpdate', () => {
  it('offers the newer version of the same block', () => {
    expect(evidenceUpdate(section(quoted), latest(2))).toEqual({
      kind: 'result',
      evidence: {
        revisionId: 'rev-2',
        blockId: 'b1',
        blockType: 'sheet',
        recordIdentifier: 'EXP-1',
        recordId: 'e1',
        revisionVersion: 2,
      },
    })
  })

  it('offers nothing when it is up to date, or the block is gone', () => {
    expect(evidenceUpdate(section(quoted), latest(1))).toBeNull()
    expect(evidenceUpdate(section(quoted), latest(2, 'other'))).toBeNull()
    expect(evidenceUpdate(section({}), latest(2))).toBeNull()
  })

  it('refreshes a whole comparison when one of its experiments moved on', () => {
    const comparison = [compared('e1', 1), compared('e2', 4)]

    expect(evidenceUpdate(section({ comparison }), latest(2))).toEqual({
      kind: 'comparison',
      recordIds: ['e1', 'e2'],
    })
    expect(evidenceUpdate(section({ comparison }), latest(1))).toBeNull()
  })
})

describe('quotedRecordIds', () => {
  it('names each experiment once, compared ones included', () => {
    expect(
      quotedRecordIds([
        section(quoted),
        section({}),
        section({ comparison: [compared('e2', 1), compared('e1', 1)] }),
      ]),
    ).toEqual(['e1', 'e2'])
  })
})

describe('fetchProjectEvidence', () => {
  const row = (blocks: unknown[]) => ({
    id: 'e1',
    identifier: 'EXP-1',
    title: 'Loads',
    kind: 'experiment',
    status: 'approved',
    revisions: [
      {
        id: 'rev-1',
        structure_version: 1,
        created_at: '2026-12-01T09:00:00Z',
        block_snapshot: blocks,
        revision_sheet_evidence: [
          {
            block_id: 'sheet-1',
            columns: [
              { id: 'load', label: 'Load' },
              { id: 'flux', label: 'Flux (LMH)' },
            ],
          },
        ],
      },
    ],
  })

  it('lists each result of the latest submitted version', async () => {
    const list = vi.fn(async () => [
      row([
        {
          id: 'm1',
          type: 'metric',
          order: 2,
          payload: { label: 'Best flux', value: '39.1', unit: 'LMH' },
        },
        { id: 'sheet-1', type: 'sheet', order: 1, payload: {} },
      ]),
      { id: 'never-submitted', revisions: [] },
    ])

    const found = await fetchProjectEvidence(
      dataClientTestDouble({ list }),
      'p1',
      'flux "50 L"',
    )

    expect(found).toHaveLength(1)
    expect(found[0].items.map(({ blockId, type }) => [blockId, type])).toEqual([
      ['sheet-1', 'sheet'],
      ['m1', 'metric'],
    ])
    expect(found[0].items[1].detail).toContain('39.1')
    expect(list).toHaveBeenCalledWith(
      'records',
      expect.stringContaining('project_id=eq.p1'),
    )
  })
})
