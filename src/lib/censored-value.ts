import { z } from 'zod'

/**
 * Results at a limit of detection or quantitation, such as "<LOD" or "<0.5".
 *
 * A limited result is kept as text with the sign first and the number exactly as
 * typed ("<0.50"), or the label alone ("<LOD") when no number was given. A column of
 * numbers can hold these next to plain numbers. Charts and statistics read them
 * through one policy so every screen says the same thing about how they are treated.
 */

export type LimitSign = '<' | '>'

export interface CensoredValue {
  sign: LimitSign
  /** The limit as a number, or null when only a label such as LOD was given. */
  limit: number | null
  /** The label after the sign when there is no number, such as LOD. */
  label: string | null
  /** The canonical stored text, such as <0.50 or <LOD. */
  text: string
}

/** How a result below a limit is counted in charts and statistics. */
export type CensoredPolicy = 'half-limit' | 'limit' | 'exclude'

export const DEFAULT_CENSORED_POLICY: CensoredPolicy = 'half-limit'

const SIGNS = new Map<string, LimitSign>([
  ['<', '<'],
  ['≤', '<'],
  ['<=', '<'],
  ['＜', '<'],
  ['>', '>'],
  ['≥', '>'],
  ['>=', '>'],
  ['＞', '>'],
])

/** What a sheet cell or a file field can hold. */
export type CellScalar =
  | string
  | number
  | boolean
  | null
  | undefined
  | ReadonlyArray<string | number | boolean | null>

function signOf(text: string): LimitSign {
  return SIGNS.get(text) ?? '<'
}

const NUMBER = '(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?'

const WITH_NUMBER = new RegExp(`^(<=?|>=?|≤|≥|＜|＞)\\s*(${NUMBER})$`)

const WITH_LABEL = /^(<=?|>=?|≤|≥|＜|＞)\s*([A-Za-z][A-Za-z0-9-]{0,11})$/

/** Reads "<0.5", "< 0.5", "≤0.5" or "<LOD"; anything else is not a limited result. */
export function parseCensored(raw: CellScalar): CensoredValue | null {
  const text = z.string().safeParse(raw).data

  if (text === undefined) return null
  const trimmed = text.trim()

  const numeric = WITH_NUMBER.exec(trimmed)

  if (numeric) {
    const sign = signOf(numeric[1])
    const limit = Number(numeric[2])

    if (!Number.isFinite(limit)) return null

    return { sign, limit, label: null, text: `${sign}${numeric[2]}` }
  }

  const labelled = WITH_LABEL.exec(trimmed)

  if (labelled) {
    const sign = signOf(labelled[1])

    return {
      sign,
      limit: null,
      label: labelled[2],
      text: `${sign}${labelled[2]}`,
    }
  }

  return null
}

export function isCensored(raw: CellScalar): boolean {
  return parseCensored(raw) !== null
}

/**
 * The number used for a limited result under a policy, or null when it is left out.
 * Below a limit counts at half of it; above a limit counts at the limit itself.
 */
export function censoredSubstitute(
  value: CensoredValue,
  policy: CensoredPolicy = DEFAULT_CENSORED_POLICY,
): number | null {
  if (policy === 'exclude' || value.limit === null) return null

  if (value.sign === '>' || policy === 'limit') return value.limit

  return value.limit / 2
}

export interface LimitNote {
  column: string
  /** The column's field id, when it has one. */
  fieldId?: string
  /** How many results sit at a limit, and how many numbers the column holds. */
  censored: number
  total: number
  policy: CensoredPolicy
  /** True when more than half sit at a limit, so a mean and spread are unreliable. */
  mostly: boolean
}

export function limitNote(
  column: string,
  censored: number,
  total: number,
  policy: CensoredPolicy = DEFAULT_CENSORED_POLICY,
  fieldId?: string,
): LimitNote {
  const note: LimitNote = {
    column,
    censored,
    total,
    policy,
    mostly: censored * 2 > total,
  }

  if (fieldId !== undefined) note.fieldId = fieldId

  return note
}

/** One sentence saying how a column's limited results were counted. */
export function limitNoteText(note: LimitNote): string {
  const share = `${note.censored} of ${note.total} ${note.column} results ${
    note.censored === 1 ? 'is' : 'are'
  } at a limit`

  const how =
    note.policy === 'exclude'
      ? 'left out'
      : note.policy === 'limit'
        ? 'counted at the limit'
        : 'counted at half the limit (or at the limit when it is a "greater than")'

  const tail = note.mostly
    ? '. More than half are at a limit, so the mean and spread are unreliable; trust the median and the counts instead'
    : ''

  return `${share}, ${how}${tail}.`
}

const finiteNumber = z.number().finite()

/** Splits mixed cells into plain numbers and limited results. */
export function splitLimited(values: ReadonlyArray<CellScalar>) {
  const numbers: number[] = []
  const limited: CensoredValue[] = []

  for (const value of values) {
    const number = finiteNumber.safeParse(value).data
    const censored = parseCensored(value)
    const text = z.string().trim().min(1).safeParse(value).data

    if (number !== undefined) numbers.push(number)
    else if (censored) limited.push(censored)
    else if (text !== undefined && Number.isFinite(Number(text)))
      numbers.push(Number(text))
  }

  return { numbers, limited }
}

/**
 * Numbers for statistics, with limited results counted under the policy, and the
 * note that says so. Returns no note when nothing sits at a limit.
 */
export function numbersWithLimits(
  column: string,
  values: ReadonlyArray<CellScalar>,
  policy: CensoredPolicy = DEFAULT_CENSORED_POLICY,
  fieldId?: string,
) {
  const { numbers, limited } = splitLimited(values)

  if (limited.length === 0) return { numbers, note: null }

  const substituted = limited.flatMap((value) => {
    const n = censoredSubstitute(value, policy)

    return n === null ? [] : [n]
  })

  return {
    numbers: [...numbers, ...substituted],
    note: limitNote(
      column,
      limited.length,
      numbers.length + limited.length,
      policy,
      fieldId,
    ),
  }
}

/** Header of the column that carries the sign for a number column, on import. */
export function limitColumnLabel(label: string): string {
  return `${label} limit`
}

/**
 * The sign and number are split for a typed column: the number goes in the numeric
 * column and the sign (or sign and label) goes in its companion text column.
 */
export function splitForColumns(raw: string) {
  const c = parseCensored(raw)

  if (!c) return { value: raw, qualifier: '' }

  return c.limit === null
    ? { value: '', qualifier: c.text }
    : { value: String(c.text.slice(1)), qualifier: c.sign }
}

interface KeyedColumn {
  key: string
  label: string
  type: string
}

/**
 * Rows read by key, such as those an analysis runs on: a number column with a text
 * column named "<label> limit" beside it holds results at a limit. They are counted
 * under the policy, and a sentence per column says how.
 */
export function applyLimitsToKeyedRows<Value>(
  columns: ReadonlyArray<KeyedColumn>,
  rows: ReadonlyArray<Record<string, Value>>,
  policy: CensoredPolicy = DEFAULT_CENSORED_POLICY,
) {
  const pairs = columns.flatMap((column) => {
    if (column.type !== 'decimal' && column.type !== 'integer') return []

    const partner = columns.find(
      (other) =>
        other.type === 'text' && other.label === limitColumnLabel(column.label),
    )

    return partner ? [{ column, partner }] : []
  })

  const none: LimitNote[] = []

  const partnerKey = new Map(
    pairs.map((pair) => [pair.column.key, pair.partner.key]),
  )

  if (pairs.length === 0) return { rows: [...rows], notes: none }
  const counts = new Map<string, number>()

  const next = rows.map((row) => {
    const copy = new Map<string, Value | number | null>(Object.entries(row))

    for (const { column, partner } of pairs) {
      const sign = parseCensored(
        `${z.string().catch('').parse(row[partner.key])}${String(row[column.key] ?? '')}`,
      )

      if (sign === null) continue
      copy.set(column.key, censoredSubstitute(sign, policy))
      counts.set(column.key, (counts.get(column.key) ?? 0) + 1)
    }

    return Object.fromEntries(copy)
  })

  const notes = pairs.flatMap(({ column }) => {
    const censored = counts.get(column.key) ?? 0

    if (censored === 0) return []

    // Every result counts, including a limit given by its label alone.
    const total = rows.filter(
      (row) =>
        (row[column.key] !== null && row[column.key] !== undefined) ||
        parseCensored(String(row[partnerKey.get(column.key) ?? ''] ?? '')) !==
          null,
    ).length

    return [
      limitNote(
        column.label,
        censored,
        Math.max(total, censored),
        policy,
        column.key,
      ),
    ]
  })

  return { rows: next, notes }
}
