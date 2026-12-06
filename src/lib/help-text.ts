/** Visible help stays to one short line; the rest moves to a hover/tap hint. */
export const HELP_VISIBLE_MAX = 90

export interface HelpParts {
  readonly short: string
  readonly more: string | null
}

/**
 * Splits help copy into a short visible line and a longer detail.
 * Text already short stays whole; otherwise the first sentence is shown and
 * the remaining sentences move to the hover detail.
 */
export function splitHelp(text: string): HelpParts {
  const trimmed = text.trim()

  if (trimmed.length <= HELP_VISIBLE_MAX) return { short: trimmed, more: null }

  const match = /^(.+?[.!?])\s+(?=\S)/s.exec(trimmed)

  if (!match?.[1]) return { short: trimmed, more: null }

  const short = match[1]
  const more = trimmed.slice(match[0].length).trim()

  return more ? { short, more } : { short: trimmed, more: null }
}
