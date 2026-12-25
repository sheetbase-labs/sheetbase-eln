import { z } from 'zod'

import { blockTypeLabel } from '#/components/notebook/block-labels'
import type { IconName } from '#/components/icons'
import { BLOCK_PICKER_OPTIONS } from './blocks/registry'
import { isRichTextPayload, richTextToPlainText } from './blocks/rich-text-data'
import { formatMetricValue } from './format-numbers'
import type { NotebookBlock } from './notebook-data'
import { t } from '#/copy'

/** The search that shows the notebook's text on a phone, not its steps. */
export const NOTEBOOK_TEXT_SEARCH = { view: 'text' } as const

export interface NotebookSection {
  blockId: string
  icon: IconName
  title: string

  /** A few words of what is inside, on the same line. */
  line: string

  /** The sheet this section shows, so its name can replace the word "Sheet". */
  sheetId?: string
}

type SectionBlock = Pick<NotebookBlock, 'id' | 'type' | 'payload'>

const text = z.string().trim().catch('')

const items = z
  .array(z.object({ checked: z.boolean().optional().catch(undefined) }))
  .catch([])

const ICONS = new Map(
  BLOCK_PICKER_OPTIONS.map((option) => [option.type, option.icon] as const),
)

function firstLine(value: string): string {
  return value.split('\n').find((line) => line.trim() !== '') ?? ''
}

/** A step, or something recorded against one: the step list shows those. */
function belongsToSteps(block: SectionBlock): boolean {
  return (
    block.type === 'procedure_step' ||
    ((block.type === 'metric' || block.type === 'plate_run') &&
      text.parse(block.payload.stepBlockId) !== '')
  )
}

function textSection(block: SectionBlock): NotebookSection | null {
  if (!isRichTextPayload(block.payload)) return null

  const { content } = block.payload.doc
  const heading = content.findIndex((node) => node.type === 'heading')
  const lines = richTextToPlainText(block.payload)

  if (!lines) return null

  const base = { blockId: block.id, icon: 'file' as const }

  if (heading === -1) return { ...base, title: firstLine(lines), line: '' }

  const under = { ...block.payload, doc: { ...block.payload.doc } }

  under.doc.content = content.filter((_node, index) => index !== heading)

  return {
    ...base,
    title: firstLine(
      richTextToPlainText({
        ...block.payload,
        doc: { ...block.payload.doc, content: [content[heading]] },
      }),
    ),
    line: firstLine(richTextToPlainText(under)),
  }
}

function hasHeading(block: SectionBlock): boolean {
  return (
    isRichTextPayload(block.payload) &&
    block.payload.doc.content.some((node) => node.type === 'heading')
  )
}

function titleOf({ type, payload }: SectionBlock): string {
  if (type === 'gate') return t('notebook.gates.blockLabel')

  return (
    (type === 'metric' && text.parse(payload.label)) || blockTypeLabel(type)
  )
}

function lineOf({ type, payload }: SectionBlock): string {
  switch (type) {
    case 'materials':
      return t('notebook.stepList.items', {
        count: items.parse(payload.items).length,
      })
    case 'checklist': {
      const list = items.parse(payload.items)

      return t('notebook.stepList.ticked', {
        done: String(list.filter((item) => item.checked).length),
        total: String(list.length),
      })
    }

    case 'metric':
      return `${formatMetricValue(payload.value)} ${text.parse(payload.unit)}`.trim()
    case 'linked_record':
      return text.parse(payload.targetIdentifier) || text.parse(payload.label)
    case 'file':
      return text.parse(payload.displayName)
    case 'callout':
    case 'conclusion':
      return firstLine(text.parse(payload.text))
    default:
      return text.parse(payload.title) || text.parse(payload.label)
  }
}

/**
 * The notebook as a short list: one line for each heading and for each block
 * that isn't text. Text with no heading of its own belongs to the text above.
 */
export function notebookSections(
  blocks: readonly SectionBlock[],
): NotebookSection[] {
  const sections: NotebookSection[] = []
  let afterText = false

  for (const block of blocks) {
    if (belongsToSteps(block)) {
      afterText = false
      continue
    }

    if (block.type === 'rich_text') {
      const section: NotebookSection | null =
        afterText && !hasHeading(block) ? null : textSection(block)

      if (section) sections.push(section)
      afterText = afterText || section !== null
      continue
    }

    afterText = false
    sections.push({
      blockId: block.id,
      icon: ICONS.get(block.type) ?? 'file',
      title: titleOf(block),
      line: lineOf(block),
      sheetId:
        block.type === 'sheet'
          ? text.parse(block.payload.instanceId) || undefined
          : undefined,
    })
  }

  return sections
}
