import { describe, expect, it } from 'vitest'

import {
  COMPARISON_BLOCK,
  RESULT_BLOCK,
  contentOf,
  reportBlockChoices,
  reportBlocks,
} from './report-blocks'
import { sectionName, sectionWords } from './report-words'
import type { ReportSection } from './reports'

const section = (over: Partial<ReportSection>): ReportSection => ({
  id: 's1',
  position: 0,
  title: 'Summary',
  description: null,
  sectionType: 'text',
  sourceType: 'free_text',
  sourceRevisionId: null,
  sourceRef: {},
  frozenPayload: {},
  validationStatus: 'valid',
  validationDetail: {},
  content: null,
  version: 3,
  ...over,
})

describe('reportBlocks', () => {
  it('opens a section written as a title and text as one text block', () => {
    const old = section({ description: 'Titre **held**.\n\n- Lot 1' })
    const [block] = reportBlocks('r1', [old])

    expect(block).toMatchObject({ id: 's1', type: 'rich_text', version: 3 })
    expect(sectionWords({ type: 'rich_text', payload: block.payload })).toEqual(
      {
        title: 'Summary',
        body: 'Titre **held**.\n\n- Lot 1',
      },
    )
  })

  it('shows a block as it was saved', () => {
    const content = { type: 'callout', payload: { text: 'Mind the pH' } }

    expect(contentOf(section({ title: '', content }))).toEqual(content)
  })

  it('shows the words of a section whose text can’t be read', () => {
    const content = { type: 'rich_text', payload: { doc: 'nonsense' } }

    const [block] = reportBlocks('r1', [
      section({ description: 'It held.', content }),
    ])

    expect(sectionWords({ type: 'rich_text', payload: block.payload })).toEqual(
      {
        title: 'Summary',
        body: 'It held.',
      },
    )
  })

  it('names a result once, by the name drawn on it when it has one', () => {
    const quoted = (
      title: string,
      block: { type: string; payload?: { label: string } },
    ) =>
      reportBlocks('r1', [
        section({
          title,
          sourceType: 'revision_block',
          frozenPayload: { block },
        }),
      ])[0]

    const metric = { id: 'm', type: 'metric', payload: { label: 'Best flux' } }

    expect(quoted('Best flux', metric)).toMatchObject({
      type: RESULT_BLOCK,
      payload: { title: '' },
    })
    expect(quoted('Flux at 300', metric).payload.title).toBe('Flux at 300')
    expect(quoted('Conclusion', { type: 'conclusion' }).payload.title).toBe('')
    expect(quoted('Flux', { type: 'sheet' }).payload.title).toBe('Flux')
  })
})

describe('reportBlockChoices', () => {
  it('offers results first, then the notebook blocks that suit a report', () => {
    const types = reportBlockChoices({ plugins: false, files: true }).map(
      ({ type }) => type,
    )

    expect(types.slice(0, 2)).toEqual([RESULT_BLOCK, COMPARISON_BLOCK])
    expect(types).toEqual(
      expect.arrayContaining(['rich_text', 'checklist', 'callout', 'file']),
    )
    expect(types).not.toContain('procedure_step')
    expect(
      reportBlockChoices({ plugins: false, files: false }).map(
        ({ type }) => type,
      ),
    ).not.toContain('file')
  })
})

describe('sectionWords', () => {
  it('reads each kind of block as text', () => {
    expect(
      sectionWords({
        type: 'metric',
        payload: {
          label: 'Yield',
          value: 84.8,
          unit: '%',
          provenance: 'n = 3',
        },
      }).body,
    ).toBe('Yield: 84.8 % (n = 3)')
    expect(
      sectionWords({
        type: 'checklist',
        payload: { items: [{ text: 'Sign', checked: true }, { text: 'Send' }] },
      }).body,
    ).toBe('- [x] Sign\n- [ ] Send')
    expect(
      sectionWords({
        type: 'file',
        payload: { displayName: 'gel.png', caption: 'Day 3' },
      }).body,
    ).toBe('gel.png. Day 3')
  })

  it('names a section with no heading by how its text starts', () => {
    expect(sectionName({ title: '', description: 'It held.\nMore' })).toBe(
      'It held.',
    )
    expect(sectionName({ title: '', description: null })).toBe('')
  })
})
