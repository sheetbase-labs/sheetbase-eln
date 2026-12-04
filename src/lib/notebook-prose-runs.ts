import type { RichTextDocument, RichTextPayload } from './blocks/rich-text-data'
import type { NotebookBlock } from './notebook-data'
import { isRichTextPayload } from './blocks/rich-text-data'

export interface ProseRunPosition {
  size: number

  indexInRun: number
  isFirst: boolean
  isLast: boolean
}

export function proseRunMembers(
  blocks: readonly { id: string; type: string }[],
) {
  const members: Partial<Record<string, ProseRunPosition>> = {}
  let runStart = 0

  while (runStart < blocks.length) {
    if (blocks[runStart].type !== 'rich_text') {
      runStart += 1
      continue
    }

    let runEnd = runStart

    while (
      runEnd + 1 < blocks.length &&
      blocks[runEnd + 1].type === 'rich_text'
    ) {
      runEnd += 1
    }

    const size = runEnd - runStart + 1

    if (size > 1) {
      for (let i = runStart; i <= runEnd; i += 1) {
        const indexInRun = i - runStart
        members[blocks[i].id] = {
          size,
          indexInRun,
          isFirst: indexInRun === 0,
          isLast: indexInRun === size - 1,
        }
      }
    }

    runStart = runEnd + 1
  }

  return members
}

function isEmptyParagraph(node: RichTextDocument['content'][number]): boolean {
  return node.type === 'paragraph' && !node.content?.length
}

export type ProseBackspaceAction = 'join' | 'delete-row' | 'none'

export function proseBackspaceAction(input: {
  currentIsEmpty: boolean
  joined: RichTextPayload | null
}): ProseBackspaceAction {
  if (input.joined) return 'join'

  return input.currentIsEmpty ? 'delete-row' : 'none'
}

export function joinProsePayloads(
  previous: NotebookBlock['payload'],
  next: NotebookBlock['payload'],
): RichTextPayload | null {
  if (!isRichTextPayload(previous) || !isRichTextPayload(next)) return null
  const [first, ...rest] = next.doc.content
  const carried = isEmptyParagraph(first) ? rest : next.doc.content

  if (carried.length === 0) return null

  return {
    doc: {
      ...previous.doc,
      content: [...previous.doc.content, ...carried],
    },
  }
}
