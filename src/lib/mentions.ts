export interface MentionCandidate {
  userId: string
  name: string
}

function normalise(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

const BOUNDARY = /[\s.,;:!?)\]}'"]/

export function extractMentions(
  body: string,
  candidates: readonly MentionCandidate[],
): string[] {
  const ordered = candidates
    .filter((candidate) => normalise(candidate.name) !== '')
    .sort((a, b) => b.name.length - a.name.length)

  const found: string[] = []
  const seen = new Set<string>()
  const lower = body.toLowerCase()

  for (
    let at = lower.indexOf('@');
    at !== -1;
    at = lower.indexOf('@', at + 1)
  ) {
    if (at > 0 && !/[\s([{'"]/.test(lower.charAt(at - 1))) continue
    const rest = lower.slice(at + 1)

    for (const candidate of ordered) {
      const name = normalise(candidate.name)

      if (!rest.startsWith(name)) continue
      const next = rest.charAt(name.length)

      if (next !== '' && !BOUNDARY.test(next)) continue

      if (!seen.has(candidate.userId)) {
        seen.add(candidate.userId)
        found.push(candidate.userId)
      }

      break
    }
  }

  return found
}

export function activeMention(
  text: string,
  caret: number,
): { query: string; start: number } | null {
  const before = text.slice(0, caret)
  const at = before.lastIndexOf('@')

  if (at === -1) return null

  if (at > 0 && !/[\s([{'"]/.test(before.charAt(at - 1))) return null
  const query = before.slice(at + 1)

  if (/\n/.test(query) || query.split(' ').length > 2) return null

  return { query, start: at }
}

export function matchMentions(
  query: string,
  candidates: readonly MentionCandidate[],
  limit = 6,
): MentionCandidate[] {
  const needle = normalise(query)

  return candidates
    .filter((candidate) => {
      const name = normalise(candidate.name)

      if (name === '') return false

      return (
        needle === '' ||
        name.startsWith(needle) ||
        name.split(' ').some((word) => word.startsWith(needle))
      )
    })
    .slice(0, limit)
}

export function insertMention(
  text: string,
  caret: number,
  name: string,
): { text: string; caret: number } | null {
  const active = activeMention(text, caret)

  if (!active) return null
  const inserted = `@${name} `

  return {
    text: text.slice(0, active.start) + inserted + text.slice(caret),
    caret: active.start + inserted.length,
  }
}
