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
export function enteredNumberText(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim()

  return TRAILING_ZEROS.test(text) && isNumberText(text) ? text : null
}

/** The number a cell holds, whether stored as a number or as its typed text. */
export function cellNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null

  if (typeof value !== 'string') return null
  const text = value.trim()

  return isNumberText(text) ? Number(text) : null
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

  if (typeof value !== 'string' || !isNumberText(value.trim())) return value

  return Number(value)
}
