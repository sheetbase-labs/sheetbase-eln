const WELL_RE = /^([A-Z]{1,2})0*([1-9]\d?)$/

export const MAX_WELL_ROWS = 32
export const MAX_WELL_COLUMNS = 48

function rowNumber(label: string): number {
  let row = 0

  for (const ch of label) row = row * 26 + (ch.charCodeAt(0) - 64)

  return row
}

export function parseWellPosition(input: string): string | null {
  const match = WELL_RE.exec(input.replace(/\s/g, '').toUpperCase())

  if (!match) return null

  const row = rowNumber(match[1])
  const column = Number(match[2])

  if (row > MAX_WELL_ROWS || column > MAX_WELL_COLUMNS) return null

  return `${match[1]}${column}`
}

export function isWellPosition(value: string): boolean {
  return parseWellPosition(value) === value
}

export function compareWellPositions(a: string, b: string): number {
  return wellSortKey(a) - wellSortKey(b)
}

function wellSortKey(value: string): number {
  const match = /^([A-Z]{1,2})(\d{1,2})$/.exec(value)

  if (!match) return Number.MAX_SAFE_INTEGER

  return rowNumber(match[1]) * 100 + Number(match[2])
}

export function wellFromText(text: string): string {
  return parseWellPosition(text) ?? text
}

export function personName(
  userId: string,
  names: ReadonlyMap<string, string> | undefined,
): string {
  return names?.get(userId) ?? userId
}

export function personFromText(
  text: string,
  names: ReadonlyMap<string, string> | undefined,
): string {
  const trimmed = text.trim()

  if (!names || names.has(trimmed)) return trimmed

  const wanted = trimmed.toLowerCase()

  const matches = [...names].filter(
    ([, name]) => name.trim().toLowerCase() === wanted,
  )

  return matches.length === 1 ? matches[0][0] : trimmed
}
