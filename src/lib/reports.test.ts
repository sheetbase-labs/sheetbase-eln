import { describe, expect, it, vi } from 'vitest'

import { dataClientTestDouble } from '#/lib/data-client-test-support'
import {
  addEvidenceSection,
  captionOf,
  createReport,
  draftReport,
  fingerprint,
  frozenBlockOf,
  payloadText,
  placeId,
  reportStatus,
  sectionKindForBlock,
  updateSection,
} from './reports'
import type { ReportSection, ReportSectionFrozenPayload } from './reports'

const stub = dataClientTestDouble

describe('placeId', () => {
  it('moves an id to a place, or puts a new one in at it', () => {
    expect(placeId(['a', 'b', 'c'], 'c', 0)).toEqual(['c', 'a', 'b'])
    expect(placeId(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c'])
    expect(placeId(['a', 'b'], 'new', 1)).toEqual(['a', 'new', 'b'])
    expect(placeId(['a', 'b'], 'a', 9)).toEqual(['b', 'a'])
    expect(placeId(['a', 'b'], 'b', -1)).toEqual(['b', 'a'])
  })
})

describe('payloadText', () => {
  it('collects every text value in order, as one line', () => {
    expect(
      payloadText({
        content: [
          { type: 'heading', content: [{ text: 'Objective' }] },
          {
            type: 'paragraph',
            content: [{ text: 'Compare  seeding\n densities' }],
          },
        ],
      }),
    ).toBe('Objective Compare seeding densities')
    expect(payloadText(null)).toBe('')
  })
})

describe('sectionKindForBlock', () => {
  it('turns charts and tables into their own section kinds', () => {
    expect(sectionKindForBlock('chart')).toEqual({
      sectionType: 'chart',
      sourceType: 'chart_block',
    })
    expect(sectionKindForBlock('table').sourceType).toBe('table_block')
    expect(sectionKindForBlock('rich_text')).toEqual({
      sectionType: 'text',
      sourceType: 'revision_block',
    })
  })
})

const sectionWith = (
  frozenPayload: ReportSectionFrozenPayload,
): ReportSection => ({
  id: 's',
  position: 1,
  title: 'T',
  description: null,
  sectionType: 'text',
  sourceType: 'revision_block',
  sourceRevisionId: 'r',
  sourceRef: { recordId: 'rec-1' },
  frozenPayload,
  validationStatus: 'valid',
  validationDetail: {},
})

describe('frozenBlockOf', () => {
  it('reads the frozen block in the shape the notebook preview takes', () => {
    const block = frozenBlockOf(
      sectionWith({
        block: { id: 'b1', type: 'rich_text', payload: { a: 1 }, order: 2 },
      }),
    )

    expect(block).toMatchObject({
      id: 'b1',
      recordId: 'rec-1',
      type: 'rich_text',
      payload: { a: 1 },
      order: 2,
      version: 1,
    })
  })

  it('returns null when nothing is frozen yet', () => {
    expect(frozenBlockOf(sectionWith({}))).toBeNull()
  })
})

describe('labels', () => {
  it('shows approved and published reports as approved', () => {
    expect(reportStatus('published')).toEqual(reportStatus('approved'))
    expect(reportStatus('draft').tone).toBe('draft')
  })

  it('shortens a checksum to something a person can read out', () => {
    expect(fingerprint('f1f5036fabcdef')).toBe('F1F5-036F')
  })
})

describe('captionOf', () => {
  const showing = (id: string, frozenPayload: ReportSectionFrozenPayload) => ({
    ...sectionWith(frozenPayload),
    id,
  })

  it('numbers tables and figures apart, in the order they appear', () => {
    const captions = captionOf([
      showing('text', {}),
      showing('compared', { comparison: { rows: [] } }),
      showing('chart', { block: { type: 'chart' } }),
      showing('sheet', { block: { type: 'sheet' } }),
    ])

    expect([...captions]).toEqual([
      ['compared', 'Table 1'],
      ['chart', 'Figure 1'],
      ['sheet', 'Table 2'],
    ])
  })
})

describe('calls', () => {
  it('starts a report from the experiments chosen', async () => {
    const rpc = vi.fn(async () => ({ id: 'def-1', record_id: 'rec-1' }))

    await draftReport(stub({ rpc }), {
      workspaceId: 'ws',
      title: ' Loads compared ',
      projectId: 'p1',
      recordIds: ['e1', 'e2'],
    })
    expect(rpc).toHaveBeenCalledWith(
      'draft_report',
      expect.objectContaining({
        p_title: 'Loads compared',
        p_record_ids: ['e1', 'e2'],
        p_project_id: 'p1',
      }),
    )
  })

  it('creates a report with the project and a trimmed title', async () => {
    const rpc = vi.fn(async () => ({ id: 'def-1', record_id: 'rec-1' }))

    const result = await createReport(stub({ rpc }), {
      workspaceId: 'ws',
      title: '  Yield  ',
      projectId: 'p1',
    })

    expect(result).toEqual({ recordId: 'rec-1', definitionId: 'def-1' })
    expect(rpc).toHaveBeenCalledWith('create_report_definition', {
      p_workspace_id: 'ws',
      p_title: 'Yield',
      p_subtitle: null,
      p_project_id: 'p1',
    })
  })

  it('adds an evidence section, then freezes the block from its revision', async () => {
    const rpc = vi.fn(async (name: string) =>
      name === 'add_report_section' ? { id: 'sec-1' } : {},
    )

    await addEvidenceSection(stub({ rpc }), {
      workspaceId: 'ws',
      definitionId: 'def-1',
      title: 'Method',
      evidence: {
        revisionId: 'rev-1',
        blockId: 'b1',
        blockType: 'chart',
        recordIdentifier: 'EXP-1',
        recordId: 'rec-9',
        revisionVersion: 3,
      },
    })
    expect(rpc).toHaveBeenNthCalledWith(
      1,
      'add_report_section',
      expect.objectContaining({
        p_section_type: 'chart',
        p_source_type: 'chart_block',
      }),
    )
    expect(rpc).toHaveBeenNthCalledWith(2, 'bind_report_section_source', {
      p_workspace_id: 'ws',
      p_section_id: 'sec-1',
      p_source_revision_id: 'rev-1',
      p_source_ref: {
        blockId: 'b1',
        recordId: 'rec-9',
        recordIdentifier: 'EXP-1',
        revisionVersion: 3,
      },
    })
  })

  it('clears a section’s text with an empty string, not null', async () => {
    const rpc = vi.fn(async () => ({}))
    await updateSection(stub({ rpc }), {
      workspaceId: 'ws',
      sectionId: 's',
      body: '',
    })
    expect(rpc).toHaveBeenCalledWith('update_report_section', {
      p_workspace_id: 'ws',
      p_section_id: 's',
      p_title: null,
      p_description: '',
    })
  })
})
