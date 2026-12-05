export interface ReviewSuggestion {
  quote: string

  replacement: string

  note: string
}

const HEADER = 'Suggested edit'
const MARK_OLD = '- '
const MARK_NEW = '+ '

function flat(value: string) {
  return value.replace(/\s*\r?\n\s*/g, ' ').trim()
}

export function encodeSuggestion(input: ReviewSuggestion): string {
  const lines = [
    HEADER,
    `${MARK_OLD}${flat(input.quote)}`,
    `${MARK_NEW}${flat(input.replacement)}`,
  ]

  if (input.note.trim()) lines.push(input.note.trim())

  return lines.join('\n')
}

export function parseSuggestion(body: string): ReviewSuggestion | null {
  const lines = body.split('\n')

  if (lines.length < 3 || lines[0] !== HEADER) return null

  if (!lines[1].startsWith(MARK_OLD) && lines[1] !== MARK_OLD.trim())
    return null

  if (!lines[2].startsWith(MARK_NEW) && lines[2] !== MARK_NEW.trim())
    return null

  return {
    quote: lines[1].slice(MARK_OLD.length),
    replacement: lines[2].slice(MARK_NEW.length),
    note: lines.slice(3).join('\n'),
  }
}
