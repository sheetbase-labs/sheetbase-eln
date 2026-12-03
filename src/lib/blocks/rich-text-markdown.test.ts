import { describe, expect, it } from 'vitest'

import { markdownToRichText, richTextToMarkdown } from './rich-text-markdown'

describe('rich text and Markdown', () => {
  it('reads headings, paragraphs, lists and marks', () => {
    const doc = markdownToRichText(
      '## Aim\n\nMake **AAV9** at *scale* with `code` and [a link](https://x.test).\n\n- one\n  - nested\n- two\n\n1. first\n2. second',
    )

    expect(doc.content.map((n) => n.type)).toEqual([
      'heading',
      'paragraph',
      'bulletList',
      'orderedList',
    ])

    const marks =
      doc.content[1].type === 'paragraph' ? doc.content[1].content : []

    expect(marks?.map((n) => n.marks?.[0]?.type)).toEqual([
      undefined,
      'bold',
      undefined,
      'italic',
      undefined,
      'code',
      undefined,
      'link',
      undefined,
    ])

    const bullets = doc.content[2]

    expect(bullets.type === 'bulletList' && bullets.content).toHaveLength(2)
  })

  it('round-trips what the editor can make', () => {
    const markdown =
      '### Plan\n\nHand over to the **plant** team, see [EXP-1](https://x.test/a).\n\n- Lock steps\n  - upstream\n- Qualify\n\n1. First\n2. Second'

    expect(richTextToMarkdown(markdownToRichText(markdown))).toBe(markdown)
  })

  it('keeps literal asterisks and an empty text as nothing', () => {
    const doc = markdownToRichText('2 \\* 3 = 6')

    expect(richTextToMarkdown(doc)).toBe('2 \\* 3 = 6')
    expect(richTextToMarkdown(markdownToRichText(''))).toBe('')
  })
})
