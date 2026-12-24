import { quantityEntry } from '#/lib/lab-units'

/** The key two spellings of one value share: case, spaces and dashes aside. */
export function valueKey(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ')
    .trim()
}

export interface DistinctValue {
  key: string
  /** Every spelling seen, most used first. */
  spellings: string[]
  rows: number
}

/**
 * Each different value once, with how many rows use it. Spellings that differ
 * only in case or spacing ("lysate", "Lysate", "LYSATE") are one value, so one
 * choice covers them all.
 */
export function distinctValues(values: readonly string[]): DistinctValue[] {
  const groups = new Map<string, Map<string, number>>()

  for (const raw of values) {
    const text = raw.trim()

    if (!text) continue
    const key = valueKey(text)
    const spellings = groups.get(key) ?? new Map<string, number>()
    spellings.set(text, (spellings.get(text) ?? 0) + 1)
    groups.set(key, spellings)
  }

  return [...groups.entries()]
    .map(([key, spellings]) => ({
      key,
      spellings: [...spellings.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([s]) => s),
      rows: [...spellings.values()].reduce((sum, n) => sum + n, 0),
    }))
    .sort((a, b) => b.rows - a.rows || a.key.localeCompare(b.key))
}

/** A storage place written as one path: "Freezer A › R2 › Box 5 › A2". */
export function placePath(parts: readonly string[]): string | null {
  const filled = parts.flatMap((p) => p.trim() || [])

  return filled.length ? filled.join(' › ') : null
}

/** Split a place written in one cell with ›, >, / or | between levels. */
export function splitPlace(text: string): string[] {
  return text
    .split(/\s*(?:›|>|\||\/(?!\d))\s*/)
    .map((p) => p.trim())
    .filter(Boolean)
}

export type QuantityResult =
  | { ok: true; value: number; unit: string; converted: boolean }
  | { ok: false; reason: 'not-a-number' | 'wrong-unit'; text: string }

/**
 * Read a quantity cell. A bare number takes the column's unit; "250 ul" or
 * "0.25 mL" is converted to it.
 */
export function readQuantity(text: string, columnUnit: string): QuantityResult {
  const entry = quantityEntry(text, columnUnit)

  if (entry.kind === 'number')
    return { ok: true, value: entry.value, unit: columnUnit, converted: false }

  if (entry.kind === 'converted')
    return { ok: true, value: entry.value, unit: columnUnit, converted: true }

  return { ok: false, reason: entry.kind, text }
}

export type DateOrder = 'day-first' | 'month-first'

const SLASHED =
  /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)(?:[ T](\d{1,2}):(\d{2}))?/

const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/

/**
 * Which way round a column's dates are written. Any first number over 12
 * settles day first, any second number over 12 settles month first; a column
 * where every date could be either is ambiguous and the person chooses.
 */
export function dateOrder(
  values: readonly string[],
): DateOrder | 'ambiguous' | 'mixed' {
  let dayFirst = false
  let monthFirst = false
  let slashed = false

  for (const value of values) {
    const m = SLASHED.exec(value.trim())

    if (!m) continue
    slashed = true

    if (Number(m[1]) > 12) dayFirst = true

    if (Number(m[2]) > 12) monthFirst = true
  }

  // Year-first dates (2024-03-15) read the same either way round.
  if (!slashed) return 'day-first'

  if (dayFirst && monthFirst) return 'mixed'

  if (dayFirst) return 'day-first'

  if (monthFirst) return 'month-first'

  return 'ambiguous'
}

/** A date as YYYY-MM-DD, or null when it can't be read. */
export function readDate(text: string, order: DateOrder): string | null {
  const value = text.trim()
  const iso = ISO.exec(value)
  let year: number
  let month: number
  let day: number

  if (iso) {
    year = Number(iso[1])
    month = Number(iso[2])
    day = Number(iso[3])
  } else {
    const m = SLASHED.exec(value)

    if (!m) return null
    const [a, b] = [Number(m[1]), Number(m[2])]
    day = order === 'day-first' ? a : b
    month = order === 'day-first' ? b : a
    year = Number(m[3])

    if (m[3].length === 2) year += year < 70 ? 2000 : 1900
  }

  const date = new Date(Date.UTC(year, month - 1, day))

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null

  return date.toISOString().slice(0, 10)
}
