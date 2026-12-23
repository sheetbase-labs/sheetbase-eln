import type * as arrowTypes from 'apache-arrow'

import type { ImportPreview, ImportSheet } from '../import-parse'
import { importHeaderUnit } from '../import-mapping'

type Arrow = typeof arrowTypes

export interface ParquetReadLimits {
  rows: number
}

/** The first bytes and the last bytes of every Parquet file. */
export function isParquetBytes(bytes: Uint8Array): boolean {
  const magic = [0x50, 0x41, 0x52, 0x31]

  return (
    bytes.byteLength >= 12 &&
    magic.every((byte, i) => bytes[i] === byte) &&
    magic.every((byte, i) => bytes[bytes.byteLength - 4 + i] === byte)
  )
}

/**
 * The unit a lake column carries in its comment: "Mass | unit: mg (UCUM mg) | note",
 * or the one-line form "Unit: mg (UCUM mg)." that field meanings use.
 */
export function unitFromComment(comment: string | null | undefined): string | null {
  if (!comment) return null

  const found =
    /(?:^|[|.]\s*)unit:\s*([^|]*?)\s*(?:\(UCUM[^)]*\))?\s*(?:[|.](?:\s|$)|$)/i.exec(
      comment,
    )

  const unit = found?.[1]?.trim().replace(/\.$/, '')

  return unit || null
}

const COMMENT_KEYS = ['comment', 'doc', 'description'] as const

const UNIT_KEYS = [
  'sheetbase.unit',
  'unit',
  'units',
  'ucum',
  'ucum_unit',
  'uom',
] as const

/**
 * A column that carries its unit in the file's own column metadata gets it in its
 * header, the way a person would write it ("Mass (mg)"). Every check that import
 * already runs on a header unit then applies unchanged: declared, convertible or refused.
 */
export function headerWithUnit(
  name: string,
  metadata: ReadonlyMap<string, string> | undefined,
): string {
  if (!metadata || importHeaderUnit(name)) return name

  for (const key of UNIT_KEYS) {
    const unit = metadata.get(key)?.trim()

    if (unit) return `${name} (${unit})`
  }

  for (const key of COMMENT_KEYS) {
    const unit = unitFromComment(metadata.get(key))

    if (unit) return `${name} (${unit})`
  }

  return name
}

function text(value: unknown): string {
  if (value === null || value === undefined) return ''

  if (typeof value === 'string') return value

  if (typeof value === 'bigint') return value.toString()

  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : ''

  if (typeof value === 'boolean') return value ? 'true' : 'false'

  if (value instanceof Date) return value.toISOString()

  if (value instanceof Uint8Array) return ''

  return JSON.stringify(value, (_key, inner: unknown) =>
    typeof inner === 'bigint' ? inner.toString() : inner,
  )
}

function cell(arrow: Arrow, type: arrowTypes.DataType, value: unknown): string {
  if (value === null || value === undefined) return ''

  if (arrow.DataType.isDate(type) || arrow.DataType.isTimestamp(type)) {
    const instant = new Date(
      typeof value === 'bigint' ? Number(value) : Number(value),
    )

    if (Number.isNaN(instant.getTime())) return ''

    return arrow.DataType.isDate(type)
      ? instant.toISOString().slice(0, 10)
      : instant.toISOString()
  }

  if (arrow.DataType.isDecimal(type)) {
    const decimal = value as { toString: () => string }

    return decimal.toString()
  }

  return text(value)
}

/**
 * Reads a Parquet file into the same sheet every other import format produces. Rows
 * are never dropped: a file over the row cap is refused with its size, not cut.
 */
export async function readParquetSheet(
  bytes: Uint8Array,
  limits: ParquetReadLimits,
  fail: (message: string) => Error,
): Promise<ImportPreview> {
  if (!isParquetBytes(bytes))
    throw fail('This file is not a Parquet file, or it is cut short.')

  const [arrow, parquet] = await Promise.all([
    import('apache-arrow'),
    import('parquet-wasm/node'),
  ])

  let table: arrowTypes.Table

  try {
    table = arrow.tableFromIPC(parquet.readParquet(bytes).intoIPCStream())
  } catch {
    throw fail(
      'Could not read this Parquet file. It may use an encoding Sheetbase does not read yet.',
    )
  }

  if (table.numRows > limits.rows)
    throw fail(
      `The file has ${table.numRows.toLocaleString()} rows; one import takes up to ${limits.rows.toLocaleString()}. Split the file or load it through a data connector.`,
    )

  const fields = table.schema.fields

  const used = new Set<string>()

  const headers = fields.map((field) => {
    const base = headerWithUnit(field.name, field.metadata)

    let header = base

    for (let n = 2; used.has(header); n += 1) header = `${base} ${n}`
    used.add(header)

    return header
  })

  const vectors = fields.map((field) => table.getChild(field.name))

  const rows: ImportSheet['rows'] = []

  for (let i = 0; i < table.numRows; i += 1) {
    const row: Record<string, string> = {}

    fields.forEach((field, c) => {
      const header = headers[c]

      if (header === undefined) return
      row[header] = cell(arrow, field.type, vectors[c]?.get(i))
    })
    rows.push(row)
  }

  return {
    format: 'parquet',
    sheets: [{ name: 'Parquet', headers, rows }],
    detectedTypes: fields.map((field) => String(field.type)),
  }
}
