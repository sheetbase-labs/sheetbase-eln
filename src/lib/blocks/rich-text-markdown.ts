/**
 * A rich-text block and Markdown, both ways. A project's description is kept
 * as Markdown (so the API, the assistant and a webhook read plain text) and
 * written in the notebook's own editor, which holds a rich-text document.
 * Only what that editor can make is handled: paragraphs, two heading levels,
 * bullet and numbered lists, and bold, italic, code, sub/superscript and links.
 */
import type {
  RichTextDocument,
  RichTextHeadingNode,
  RichTextListItemNode,
  RichTextListNode,
  RichTextMark,
  RichTextTextNode,
} from './rich-text-data'

type Marks = RichTextMark[]

const INLINE: Array<{
  pattern: RegExp
  mark: (match: RegExpExecArray) => RichTextMark
  inner: (match: RegExpExecArray) => string
  literal?: boolean
}> = [
  {
    pattern: /`([^`]+)`/,
    mark: () => ({ type: 'code' }),
    inner: (m) => m[1],
    literal: true,
  },
  {
    pattern: /\[([^\]]+)\]\(([^)\s]+)\)/,
    mark: (m) => ({ type: 'link', attrs: { href: m[2] } }),
    inner: (m) => m[1],
  },
  {
    pattern: /\*\*(.+?)\*\*|__(.+?)__/,
    mark: () => ({ type: 'bold' }),
    inner: (m) => m[1] || m[2],
  },
  {
    pattern: /\*([^*\s][^*]*?)\*|(?<![\w\\])_([^_\s][^_]*?)_(?!\w)/,
    mark: () => ({ type: 'italic' }),
    inner: (m) => m[1] || m[2],
  },
  {
    pattern: /<sub>(.+?)<\/sub>/,
    mark: () => ({ type: 'subscript' }),
    inner: (m) => m[1],
  },
  {
    pattern: /<sup>(.+?)<\/sup>/,
    mark: () => ({ type: 'superscript' }),
    inner: (m) => m[1],
  },
]

function text(value: string, marks: Marks): RichTextTextNode[] {
  const plain = value.replace(/\\([\\`*_[\]<>])/g, '$1')

  if (!plain) return []

  return [
    marks.length
      ? { type: 'text', text: plain, marks }
      : { type: 'text', text: plain },
  ]
}

function inline(source: string, marks: Marks = []): RichTextTextNode[] {
  let best: {
    index: number
    match: RegExpExecArray
    rule: (typeof INLINE)[number]
  } | null = null

  for (const rule of INLINE) {
    const match = rule.pattern.exec(source)

    if (match && (!best || match.index < best.index))
      best = { index: match.index, match, rule }
  }

  if (!best) return text(source, marks)
  const { index, match, rule } = best
  const mark = rule.mark(match)
  const inner = rule.inner(match)

  return [
    ...text(source.slice(0, index), marks),
    ...(rule.literal
      ? text(inner, [...marks, mark])
      : inline(inner, [...marks, mark])),
    ...inline(source.slice(index + match[0].length), marks),
  ]
}

const HEADING = /^(#{1,6})\s+(.*)$/
const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/

interface OpenList {
  indent: number
  list: RichTextListNode
  item: RichTextListItemNode | null
}

/** Markdown to the notebook's rich-text document. */
export function markdownToRichText(markdown: string): RichTextDocument {
  const content: RichTextDocument['content'] = []
  let paragraph: string[] = []
  let lists: OpenList[] = []

  const flushParagraph = () => {
    if (!paragraph.length) return
    content.push({ type: 'paragraph', content: inline(paragraph.join(' ')) })
    paragraph = []
  }

  const flushLists = () => {
    lists = []
  }

  for (const raw of markdown.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.replace(/\s+$/, '')

    if (!line.trim()) {
      flushParagraph()
      flushLists()
      continue
    }

    const heading = HEADING.exec(line)

    if (heading) {
      flushParagraph()
      flushLists()

      const node: RichTextHeadingNode = {
        type: 'heading',
        attrs: { level: heading[1].length <= 2 ? 2 : 3 },
        content: inline(heading[2]),
      }

      content.push(node)
      continue
    }

    const item = ITEM.exec(line)

    if (item) {
      flushParagraph()
      const indent = item[1].replace(/\t/g, '  ').length
      const ordered = /\d/.test(item[2])

      while ((lists.at(-1)?.indent ?? -1) > indent) lists.pop()
      let current = lists.at(-1)

      if (!current || current.indent < indent) {
        const created: RichTextListNode = {
          type: ordered ? 'orderedList' : 'bulletList',
          content: [],
        }

        if (current?.item) current.item.content.push(created)
        else content.push(created)
        current = { indent, list: created, item: null }
        lists.push(current)
      }

      const listItem: RichTextListItemNode = {
        type: 'listItem',
        content: [{ type: 'paragraph', content: inline(item[3]) }],
      }

      current.list.content.push(listItem)
      current.item = listItem
      continue
    }

    flushLists()
    paragraph.push(line.trim())
  }

  flushParagraph()

  return {
    type: 'doc',
    content: content.length ? content : [{ type: 'paragraph' }],
  }
}

function escape(value: string): string {
  return value.replace(/([\\`*_[\]<>])/g, '\\$1')
}

function runs(nodes: RichTextTextNode[] | undefined): string {
  return (nodes ?? [])
    .map((node) => {
      const marks = node.marks ?? []

      const has = (type: RichTextMark['type']) =>
        marks.some((m) => m.type === type)

      let out = has('code') ? `\`${node.text}\`` : escape(node.text)

      if (has('subscript')) out = `<sub>${out}</sub>`

      if (has('superscript')) out = `<sup>${out}</sup>`

      if (has('italic')) out = `*${out}*`

      if (has('bold')) out = `**${out}**`

      const link = marks.find((m) => m.type === 'link')

      if (link?.type === 'link') out = `[${out}](${link.attrs.href})`

      return out
    })
    .join('')
}

function list(node: RichTextListNode, depth: number): string[] {
  const pad = '  '.repeat(depth)

  return node.content.flatMap((item, index) => {
    const marker = node.type === 'orderedList' ? `${index + 1}.` : '-'
    const lines: string[] = []
    let first = true

    for (const child of item.content) {
      if (child.type === 'paragraph') {
        lines.push(
          `${first ? `${pad}${marker} ` : `${pad}  `}${runs(child.content)}`,
        )
        first = false
      } else lines.push(...list(child, depth + 1))
    }

    return lines
  })
}

function block(node: RichTextDocument['content'][number]): string {
  if (node.type === 'heading')
    return `${'#'.repeat(node.attrs.level)} ${runs(node.content)}`

  if (node.type === 'paragraph') return runs(node.content)

  return list(node, 0).join('\n')
}

/** The notebook's rich-text document as Markdown; an empty document is ''. */
export function richTextToMarkdown(doc: RichTextDocument): string {
  return doc.content
    .map(block)
    .filter((part) => part.trim())
    .join('\n\n')
}
