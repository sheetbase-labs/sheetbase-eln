import type { JSONContent } from '@tiptap/react'

/** Text a plugin's slash command gives back, as paragraphs for the editor. */
export function pluginInsertContent(text: string): JSONContent[] {
  const lines: string[] = []

  for (const raw of text.replaceAll('\r\n', '\n').split('\n')) {
    const line = raw.trimEnd()

    // Collapse runs of blank lines so a command cannot space the page out.
    if (line === '' && lines.at(-1) === '') continue
    lines.push(line)
  }

  return lines.map((line) =>
    line === ''
      ? { type: 'paragraph' }
      : { type: 'paragraph', content: [{ type: 'text', text: line }] },
  )
}
