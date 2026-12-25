import { describe, expect, it } from 'vitest'

import { notebookSections } from './notebook-sections'
import type { NotebookBlock } from './notebook-data'

type Payload = NotebookBlock['payload']

const block = (id: string, type: string, payload: Payload) => ({
  id,
  type,
  payload,
})

const paragraph = (text: string) => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
})

const heading = (text: string) => ({
  type: 'heading',
  attrs: { level: 2 },
  content: [{ type: 'text', text }],
})

const prose = (id: string, ...content: Payload[]) =>
  block(id, 'rich_text', { doc: { type: 'doc', content } })

describe('notebookSections', () => {
  it('names a text by its heading and shows its first line', () => {
    const [section] = notebookSections([
      prose('a', heading('Objective'), paragraph('Screen three filters.')),
    ])

    expect(section).toMatchObject({
      blockId: 'a',
      title: 'Objective',
      line: 'Screen three filters.',
    })
  })

  it('keeps text with no heading under the text above it', () => {
    const sections = notebookSections([
      prose('a', heading('Method')),
      prose('b', paragraph('Spin at 300 g.')),
      block('c', 'sheet', { instanceId: 'sheet-1' }),
      prose('d', paragraph('Read from the plate.')),
    ])

    expect(sections.map((section) => section.blockId)).toEqual(['a', 'c', 'd'])
    expect(sections[1]?.sheetId).toBe('sheet-1')
    expect(sections[2]?.title).toBe('Read from the plate.')
  })

  it('leaves steps and what was recorded against them to the step list', () => {
    const sections = notebookSections([
      block('s', 'procedure_step', { text: 'Thaw', completed: false }),
      block('r', 'metric', { label: 'Titre', value: 4, stepBlockId: 's' }),
      block('m', 'metric', { label: 'Best titre', value: 7.5, unit: 'g/L' }),
    ])

    expect(sections).toHaveLength(1)
    expect(sections[0]).toMatchObject({ title: 'Best titre', line: '7.5 g/L' })
  })

  it('skips an empty text and counts a list', () => {
    const sections = notebookSections([
      prose('e', { type: 'paragraph' }),
      block('l', 'checklist', {
        items: [{ text: 'a', checked: true }, { text: 'b' }],
      }),
    ])

    expect(sections).toHaveLength(1)
    expect(sections[0]?.line).toBe('1 of 2 ticked')
  })
})
