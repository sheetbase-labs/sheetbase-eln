import { parseWellPosition } from './well-person'
import { importHeaderUnit } from '#/lib/import-mapping'
import { parseDuration, parseTimeOfDay } from '#/lib/time-duration'

export const INFERRED_TYPES = [
  'text',
  'integer',
  'decimal',
  'boolean',
  'date',
  'timestamp',
  'time',
  'duration',
  'well',
] as const

export type InferredType = (typeof INFERRED_TYPES)[number]

export interface InferredColumn {
  source: string

  name: string

  key: string
  type: InferredType

  unit: string | null
  examples: string[]

  emptyCount: number

  keep: boolean
}

const INTEGER = /^-?\d+$/
const DECIMAL = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const BOOLEAN = new Set(['true', 'false', 'yes', 'no'])

const WELL_HEADER = /\b(?:wells?|positions?|pos|plate)\b/i
const NOT_A_WELL_HEADER = /\b(?:sample|id|name|label|batch|lot)\b/i
const PLATE_ROWS = /^[A-P]/

// "S1" parses as a well, but so does any short code. A column is a well
// position only when its header says so, or its values fill rows of a real
// plate (A to P) and the header does not name something else.
function looksLikeWells(values: string[], header: string): boolean {
  if (!values.every((value) => parseWellPosition(value) !== null)) return false

  if (WELL_HEADER.test(header)) return true

  if (NOT_A_WELL_HEADER.test(header)) return false

  const wells = values.map((value) => parseWellPosition(value) ?? '')

  return (
    wells.every((well) => PLATE_ROWS.test(well)) &&
    new Set(wells.map((well) => well.replace(/\d+$/, ''))).size >= 3
  )
}

export function inferColumnType(values: string[], header = ''): InferredType {
  if (values.length === 0) return 'text'

  const leadingZero = (value: string) => /^-?0\d/.test(value)

  if (values.every((value) => INTEGER.test(value) && !leadingZero(value))) {
    return values.every((value) => Number.isSafeInteger(Number(value)))
      ? 'integer'
      : 'decimal'
  }

  if (values.every((value) => DECIMAL.test(value) && !leadingZero(value))) {
    return 'decimal'
  }

  if (values.every((value) => BOOLEAN.has(value.toLowerCase())))
    return 'boolean'

  if (values.every((value) => DATE.test(value))) return 'date'

  if (
    values.every(
      (value) => TIMESTAMP.test(value) && !Number.isNaN(Date.parse(value)),
    )
  ) {
    return 'timestamp'
  }

  if (values.every((value) => parseTimeOfDay(value) !== null)) return 'time'

  if (
    values.every(
      (value) => /[a-z]/i.test(value) && parseDuration(value) !== null,
    )
  )
    return 'duration'

  if (looksLikeWells(values, header)) return 'well'

  return 'text'
}

export function columnNameFromHeader(header: string, position: number): string {
  const bare = header
    .replace(/\s*(?:\([^()]+\)|\[[^[\]]+\])\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()

  return bare || `Column ${position + 1}`
}

export function columnKeyFromName(name: string, taken: ReadonlySet<string>) {
  let base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')

  if (!/^[a-z]/.test(base)) base = `c_${base}`.replace(/_$/, '')
  base = base.slice(0, 50) || 'column'
  let key = base

  for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`

  return key
}

export function inferImportColumns(
  headers: readonly string[],
  rows: ReadonlyArray<Record<string, string>>,
): InferredColumn[] {
  const taken = new Set<string>()

  return headers.map((source, position) => {
    const present: string[] = []
    let emptyCount = 0

    for (const row of rows) {
      const value = (row[source] ?? '').trim()

      if (value === '') emptyCount += 1
      else present.push(value)
    }

    const type = inferColumnType(present, source)
    const name = columnNameFromHeader(source, position)
    const key = columnKeyFromName(name, taken)
    taken.add(key)

    const unit =
      type === 'integer' || type === 'decimal' ? importHeaderUnit(source) : null

    return {
      source,
      name,
      key,
      type,
      unit,
      examples: [...new Set(present)].slice(0, 3),
      emptyCount,
      keep: present.length > 0,
    }
  })
}
