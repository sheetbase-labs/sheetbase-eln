export const RECORD_REF =
  /\b(?:EXP|SMP|MAT|PRT|DS|INS|PRJ|PL|AN|SHP)-\d{3,6}\b/g

export function recordRefsIn(text: string, limit = 12): string[] {
  const seen = new Set<string>()

  for (const match of text.matchAll(RECORD_REF)) {
    seen.add(match[0])

    if (seen.size >= limit) break
  }

  return [...seen]
}
