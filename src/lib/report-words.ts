import { z } from 'zod'

import { isRichTextPayload } from '#/lib/blocks/rich-text-data'
import { richTextToMarkdown } from '#/lib/blocks/rich-text-markdown'
import {
  CONCLUSION_VERDICT_LABELS,
  conclusionVerdictOf,
} from '#/lib/conclusion-block'
import type { NotebookBlock } from '#/lib/notebook-data'

const words = z
  .union([z.string(), z.number().transform(String)])
  .transform((value) => value.trim())
  .catch('')

const checklist = z
  .array(z.object({ text: words, checked: z.boolean().catch(false) }))
  .catch([])

type Payload = NotebookBlock['payload']

/** A section's heading and the text under it. */
export interface SectionWords {
  title: string
  body: string
}

const line = (parts: readonly string[], join = ' ') =>
  parts.filter(Boolean).join(join)

function textWords(payload: Payload): SectionWords {
  if (!isRichTextPayload(payload)) return { title: '', body: '' }
  const [first, ...rest] = payload.doc.content

  if (payload.doc.content.length === 0) return { title: '', body: '' }

  const heading =
    first.type === 'heading'
      ? (first.content ?? [])
          .map((run) => run.text)
          .join('')
          .trim()
      : ''

  if (!heading || heading.length > 300)
    return { title: '', body: richTextToMarkdown(payload.doc) }

  return {
    title: heading,
    body: richTextToMarkdown({ type: 'doc', content: rest }),
  }
}

/**
 * A block as a title and text, which is what the API, the assistant and
 * search read. A heading that text starts with is its title.
 */
export function sectionWords({
  type,
  payload,
}: {
  type: string
  payload: Payload
}): SectionWords {
  const of = (key: string) => words.parse(payload[key])

  switch (type) {
    case 'rich_text':
      return textWords(payload)
    case 'checklist':
      return {
        title: '',
        body: checklist
          .parse(payload.items)
          .map((item) => `- [${item.checked ? 'x' : ' '}] ${item.text}`)
          .join('\n'),
      }
    case 'metric':
      return {
        title: '',
        body: line([
          of('label') && `${of('label')}:`,
          of('value'),
          of('unit'),
          of('provenance') && `(${of('provenance')})`,
        ]),
      }
    case 'conclusion':
      return {
        title: '',
        body: line(
          [
            of('text'),
            of('verdict') &&
              CONCLUSION_VERDICT_LABELS[conclusionVerdictOf(payload.verdict)],
            of('basis'),
          ],
          '\n\n',
        ),
      }
    case 'linked_record':
      return {
        title: '',
        body: line([of('targetIdentifier'), of('label')]),
      }
    case 'file':
      return { title: '', body: line([of('displayName'), of('caption')], '. ') }
    default:
      return { title: '', body: of('text') }
  }
}

/** What to call a section that may have no heading. */
export function sectionName(section: {
  title: string
  description: string | null
}): string {
  const text = section.title || (section.description ?? '').split('\n')[0]

  return text.length > 60 ? `${text.slice(0, 59).trimEnd()}…` : text
}
