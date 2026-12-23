/**
 * A number kept as it was typed.
 *
 * 1.0, 5.00 and 2.50 say how precisely something was measured, and a JSON
 * number cannot hold that: it saves 1, 5 and 2.5. A sheet therefore keeps a
 * number as text when its typed form is not its plain form, and as a plain
 * number otherwise. Both mean the same number wherever one is read.
 *
 * The database accepts the same text (`internal.sheet_number_text_matches`),
 * so a later kind of value that is a number with a note on it, such as a
 * result below a detection limit, extends that one place and this one.
 */

import { z } from 'zod'

import { parseCensored } from './censored-value'

/** Plain decimal notation: optional minus, digits, an optional point and digits. */
const PLAIN_DECIMAL = /^-?(?:\d+\.?\d*|\.\d+)$/

/** A decimal that ends in a zero after the point, so its plain form is shorter. */
const TRAILING_ZEROS = /^-?(?:0|[1-9]\d*)\.\d*0$/

/** True when the text reads as one plain number, such as `1.0` or `-3`. */
export function isNumberText(text: string): boolean {
  return PLAIN_DECIMAL.test(text) && Number.isFinite(Number(text))
}

/**
 * The text to store for something typed into a number column, or null when the
 * plain number already says all of it. Only trailing zeros after the point are
 * worth keeping: `1.0`, `2.50`.
 */
export function enteredNumberText<Raw>(raw: Raw): string | null {
  const parsed = z.string().safeParse(raw)

  if (!parsed.success) return null
  const text = parsed.data.trim()

  return TRAILING_ZEROS.test(text) && isNumberText(text) ? text : null
}

/** The number a cell holds, whether stored as a number or as its typed text. */
export function cellNumber<Value>(value: Value): number | null {
  const number = z.number().finite().safeParse(value)

  if (number.success) return number.data
  const text = z.string().safeParse(value)

  if (!text.success) return null
  const trimmed = text.data.trim()

  return isNumberText(trimmed) ? Number(trimmed) : null
}

/**
 * True when a number column holds a result at a limit ('<0.5', '<LOD'). It has no
 * number to range-check, so the field's range rules do not apply to it.
 */
export function isLimitedResult<Value>(
  logicalType: string,
  value: Value,
): boolean {
  if (logicalType !== 'decimal' && logicalType !== 'integer') return false

  return parseCensored(z.string().safeParse(value).data) !== null
}

/**
 * What to check when a number column holds a number's typed text: the number it
 * stands for. Anything else, units included, is left for the field's own rules.
 */
export function numberForChecks<Value>(
  logicalType: string,
  value: Value,
): Value | number {
  if (logicalType !== 'decimal' && logicalType !== 'integer') return value
  const text = z.string().safeParse(value)

  if (!text.success || !isNumberText(text.data.trim())) return value

  return Number(text.data)
}
