import { z } from 'zod'

const EMPTY_MARKS = new Set(['', '—', '–', '-', '…', '...'])

/** A value a phone row can show: text, a list of parts, or nothing. */
const factSchema = z.union([
  z.string(),
  z.array(z.unknown()),
  z.null(),
  z.undefined(),
])

export type FactValue = z.infer<typeof factSchema>

/** Anything else (a number, a date) is a value, so it counts as one. */
const OTHER_VALUE = 'value'

export const factOf = factSchema.catch(OTHER_VALUE)

export function isEmptyValue(value: FactValue): boolean {
  if (value === undefined || value === null) return true

  if (Array.isArray(value)) return value.length === 0

  return EMPTY_MARKS.has(value.trim())
}

/** A short last fact (a date, a person) stays whole; a long one is cut. */
const WHOLE_FACT_MAX = 28

export function isShort(value: FactValue): boolean {
  const text = z.string().safeParse(value)

  return !text.success || text.data.length <= WHOLE_FACT_MAX
}

/** The second line of a phone row: the parts that have a value, in a line. */
export function factsLine(parts: readonly (string | null | undefined)[]) {
  return parts
    .flatMap((part) => (part && !isEmptyValue(part) ? [part.trim()] : []))
    .join(' · ')
}

/** A date says nothing until it says of what: expected, needed by, reported. */
export function startsWithDate(text: string): boolean {
  return /^\d{1,2} [A-Z][a-z]{2} \d{4}/.test(text.trim())
}

/** A number, or a yes or no, on its own says nothing without its column's name beside it. */
const BARE_NUMBER = /^(?:[\d.,\s]+%?|yes|no)$/i

export function isBareNumber(text: string): boolean {
  return BARE_NUMBER.test(text.trim()) && text.trim() !== ''
}
