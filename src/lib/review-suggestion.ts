/**
 * A reviewer's suggested edit is a comment whose body carries the words it
 * would replace and the words it would put there, so it travels through the
 * same drafts, threads, API, MCP and webhook paths as every other comment.
 *
 * The body is plain text a person can read anywhere:
 *
 *   Suggested edit
 *   - the words as submitted
 *   + the words suggested
 *   Optional note from the reviewer
 */
export interface ReviewSuggestion {
  /** The words (or cell value) the reviewer selected. */
  quote: string
  /** What they suggest instead. May be empty to suggest removing the words. */
  replacement: string
  /** An optional word of explanation. */
  note: string
}

const HEADER = 'Suggested edit'
const MARK_OLD = '- '
const MARK_NEW = '+ '

/** One line each: a line break inside a quote becomes a space. */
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

/** The suggestion a comment body carries, or null for an ordinary comment. */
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
