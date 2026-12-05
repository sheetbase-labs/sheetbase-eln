import { z } from 'zod'

import type { NotebookBlock } from './notebook-data'

export interface NotebookOutlineEntry {
  blockId: string
  order: number
  level: 2 | 3
  text: string

  anchorId: string
}

interface OutlineRichTextNode {
  type?: string
  attrs?: { level?: number }
  text?: string
  content?: OutlineRichTextNode[]
}

const outlineNodeSchema: z.ZodType<OutlineRichTextNode> = z.lazy(() =>
  z
    .object({
      type: z.string().optional().catch(undefined),
      attrs: z
        .object({ level: z.number().optional().catch(undefined) })
        .optional()
        .catch(undefined),
      text: z.string().optional().catch(undefined),
      content: z.array(outlineNodeSchema.catch({})).optional().catch(undefined),
    })
    .catch({}),
)

const outlineDocumentSchema = z.object({
  doc: z
    .object({ content: z.array(outlineNodeSchema.catch({})).optional() })
    .optional(),
})

function outlineContent(
  payload: NotebookBlock['payload'],
): OutlineRichTextNode[] {
  const document = outlineDocumentSchema.safeParse(payload)

  return document.success ? (document.data.doc?.content ?? []) : []
}

function headingText(node: OutlineRichTextNode): string {
  const parts: string[] = []

  const walk = (content: Array<OutlineRichTextNode> | undefined) => {
    for (const child of content ?? []) {
      if (child.text !== undefined) parts.push(child.text)

      if (Array.isArray(child.content)) walk(child.content)
    }
  }

  walk(node.content)

  return parts.join('').replace(/\s+/g, ' ').trim()
}

export function notebookOutline(
  blocks: ReadonlyArray<
    Pick<NotebookBlock, 'id' | 'order' | 'type' | 'payload'>
  >,
): NotebookOutlineEntry[] {
  const entries: NotebookOutlineEntry[] = []

  for (const block of [...blocks].sort((a, b) => a.order - b.order)) {
    if (block.type !== 'rich_text') continue

    const doc = block.payload
    const content = outlineContent(doc)
    content.forEach((node, index) => {
      if (node.type !== 'heading') return
      const level = node.attrs?.level

      if (level !== 2 && level !== 3) return
      entries.push({
        blockId: block.id,
        order: block.order,
        level,
        text: headingText(node) || `Heading ${index + 1}`,
        anchorId: `section-${block.id}-h${index}`,
      })
    })
  }

  return entries
}

export interface NotebookSectionSpan {
  blockIds: string[]
  nodeRange?: { blockId: string; from: number; to: number }
}

interface OpenSection {
  anchorId: string
  level: 2 | 3
  startBlockId: string

  span: string[]

  startNodeCount: number

  startNodeIndex: number

  nodeEnd: number | null
}

export function notebookSectionSpans(
  blocks: ReadonlyArray<
    Pick<NotebookBlock, 'id' | 'order' | 'type' | 'payload'>
  >,
): Map<string, NotebookSectionSpan> {
  const ordered = [...blocks].sort((a, b) => a.order - b.order)
  const spans = new Map<string, NotebookSectionSpan>()
  const open: OpenSection[] = []

  const close = (section: OpenSection) => {
    if (spans.has(section.anchorId)) return

    let nodeRange: NotebookSectionSpan['nodeRange']
    const to = section.nodeEnd ?? section.startNodeCount

    if (section.startNodeIndex + 1 < to) {
      nodeRange = {
        blockId: section.startBlockId,
        from: section.startNodeIndex + 1,
        to,
      }
    }

    const span: NotebookSectionSpan = { blockIds: section.span }

    if (nodeRange) span.nodeRange = nodeRange
    spans.set(section.anchorId, span)
  }

  for (const block of ordered) {
    const headings = block.type === 'rich_text' ? blockHeadings(block) : []
    const nodeCount = blockNodeCount(block)

    for (const head of headings) {
      while (open.length > 0 && open[open.length - 1].level >= head.level) {
        close(open.pop()!)
      }
    }

    for (const section of open) {
      if (section.startBlockId !== block.id) section.span.push(block.id)
    }

    for (const head of headings) {
      for (const section of open) {
        if (
          section.startBlockId === block.id &&
          section.nodeEnd === null &&
          head.level <= section.level
        ) {
          section.nodeEnd = head.index
        }
      }

      while (open.length > 0 && open[open.length - 1].level >= head.level) {
        close(open.pop()!)
      }

      open.push({
        anchorId: head.anchorId,
        level: head.level,
        startBlockId: block.id,
        span: [],
        startNodeCount: nodeCount,
        startNodeIndex: head.index,
        nodeEnd: null,
      })
    }
  }

  for (const section of open) close(section)

  return spans
}

function blockNodeCount(block: Pick<NotebookBlock, 'payload'>): number {
  return outlineContent(block.payload).length
}

function blockHeadings(
  block: Pick<NotebookBlock, 'id' | 'payload'>,
): Array<{ anchorId: string; level: 2 | 3; index: number }> {
  const content = outlineContent(block.payload)
  const result: Array<{ anchorId: string; level: 2 | 3; index: number }> = []
  content.forEach((node, index) => {
    if (node.type !== 'heading') return
    const level = node.attrs?.level

    if (level !== 2 && level !== 3) return
    result.push({ anchorId: `section-${block.id}-h${index}`, level, index })
  })

  return result
}

export function collapsedSectionBlockIds(
  spans: Map<string, NotebookSectionSpan>,
  collapsedAnchors: ReadonlySet<string>,
): Set<string> {
  const hidden = new Set<string>()

  for (const anchor of collapsedAnchors) {
    for (const blockId of spans.get(anchor)?.blockIds ?? []) hidden.add(blockId)
  }

  return hidden
}

export function collapsedSectionNodeIndexes(
  spans: Map<string, NotebookSectionSpan>,
  collapsedAnchors: ReadonlySet<string>,
): Map<string, Set<number>> {
  const hidden = new Map<string, Set<number>>()

  for (const anchor of collapsedAnchors) {
    const range = spans.get(anchor)?.nodeRange

    if (!range) continue
    const set = hidden.get(range.blockId) ?? new Set<number>()

    for (let i = range.from; i < range.to; i += 1) set.add(i)
    hidden.set(range.blockId, set)
  }

  return hidden
}

export function sectionSpanHidesContent(span: NotebookSectionSpan): boolean {
  return span.blockIds.length > 0 || span.nodeRange !== undefined
}

export function sectionHiddenCounts(
  spans: Map<string, NotebookSectionSpan>,
  collapsedAnchors: ReadonlySet<string>,
): Map<string, number> {
  const counts = new Map<string, number>()

  for (const anchor of collapsedAnchors) {
    const span = spans.get(anchor)

    if (span && span.blockIds.length > 0) {
      counts.set(anchor, span.blockIds.length)
    }
  }

  return counts
}
