import { z } from 'zod'

import type { JsonValue } from './workspace-admin'

export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return '—'

  if (value === 0) return '0'

  const abs = Math.abs(value)

  if (Number.isInteger(value) && abs < 1e9) return value.toLocaleString('en-US')

  if (abs >= 1e6 || abs < 1e-3) return formatScientific(value)

  if (abs >= 100) return value.toFixed(1)

  return Number(value.toPrecision(3)).toString()
}

function formatNumericText(value: string): string {
  const trimmed = value.trim()

  if (trimmed === '') return value

  const parsed = Number(trimmed)

  return Number.isFinite(parsed) ? formatCount(parsed) : value
}

type DisplayValue =
  | { kind: 'number'; value: number }
  | { kind: 'text'; value: string }
  | { kind: 'other'; text: string }
  | { kind: 'absent' }

const storedScalar = z.union([
  z.number().transform((value): DisplayValue => ({ kind: 'number', value })),
  z.string().transform((value): DisplayValue => ({ kind: 'text', value })),
])

function decodeDisplayValue(raw: JsonValue | undefined): DisplayValue {
  const parsed = storedScalar.safeParse(raw)

  if (parsed.success) return parsed.data

  if (raw === null || raw === undefined) return { kind: 'absent' }

  const text = z.string().safeParse(raw)

  return { kind: 'other', text: text.success ? text.data : JSON.stringify(raw) }
}

export function formatMetricValue(raw: JsonValue | undefined): string {
  const value = decodeDisplayValue(raw)

  switch (value.kind) {
    case 'number':
      return Number.isFinite(value.value) ? formatCount(value.value) : '—'
    case 'text':
      return formatNumericText(value.value)
    case 'other':
      return value.text
    case 'absent':
      return ''
  }
}

/**
 * A cell value for display. `exact` keeps every digit ("750,000,000,000"),
 * for places where two close values are compared side by side.
 */
export function formatCellValue(
  raw: JsonValue | undefined,
  options: { exact?: boolean } = {},
): string {
  const value = decodeDisplayValue(raw)

  switch (value.kind) {
    case 'number':
      if (!Number.isFinite(value.value)) return '—'

      return options.exact
        ? value.value.toLocaleString('en-US', { maximumFractionDigits: 20 })
        : formatCount(value.value)
    case 'text':
      return value.value
    case 'other':
      return value.text
    case 'absent':
      return ''
  }
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'

  if (bytes < 1024) return `${bytes} B`

  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`

  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  }

  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

const SUPERSCRIPT = new Map([
  ['-', '⁻'],
  ['0', '⁰'],
  ['1', '¹'],
  ['2', '²'],
  ['3', '³'],
  ['4', '⁴'],
  ['5', '⁵'],
  ['6', '⁶'],
  ['7', '⁷'],
  ['8', '⁸'],
  ['9', '⁹'],
])

/**
 * The one way the app writes a number in scientific form: "4.6 × 10¹²",
 * the mantissa to `significant` figures without trailing zeros.
 */
export function formatScientific(value: number, significant = 3): string {
  if (!Number.isFinite(value)) return '—'

  if (value === 0) return '0'

  const [mantissa, exponent] = value
    .toExponential(Math.max(significant - 1, 0))
    .split('e')

  const trimmed = mantissa.includes('.')
    ? mantissa.replace(/\.?0+$/, '')
    : mantissa

  const power = String(Number(exponent))
  const superscript = Array.from(power, (c) => SUPERSCRIPT.get(c) ?? c).join('')

  return `${trimmed} × 10${superscript}`
}

/** Whether a number is big or small enough to be written in scientific form. */
export function needsScientific(value: number): boolean {
  if (!Number.isFinite(value) || value === 0) return false
  const abs = Math.abs(value)

  return abs >= 1e9 || abs < 1e-4
}

/**
 * A stored number as people read it: plain digits for everyday sizes,
 * "4.6 × 10¹²" for very large or very small ones. Numeric text is read as a
 * number; other text comes back unchanged.
 */
const magnitudeValue = z.union([
  z.number(),
  z
    .string()
    .trim()
    .min(1)
    .transform((value) => Number(value)),
])

export function formatMagnitude(
  raw: JsonValue | undefined,
): string | undefined {
  const parsed = magnitudeValue.safeParse(raw)
  const numeric = parsed.success ? parsed.data : Number.NaN

  return needsScientific(numeric) ? formatScientific(numeric) : undefined
}

/**
 * A stored number as people read it: plain digits for everyday sizes,
 * "4.6 × 10¹²" for very large or very small ones. Numeric text is read as a
 * number; other text comes back unchanged.
 */
export function formatNumber(value: number | string): string {
  return formatMagnitude(value) ?? String(value)
}
