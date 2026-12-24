import type * as arrowTypes from 'apache-arrow'
import { z } from 'zod'

import { loadParquet } from '../lake/lake-parquet'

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
export function unitFromComment(
  comment: string | null | undefined,
): string | null {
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

/** What an Arrow vector hands back for one cell. */
interface ArrowNested {
  toString: () => string
}

type ArrowCell =
  | string
  | number
  | bigint
  | boolean
  | Date
  | Uint8Array
  | ArrowNested
  | null
  | undefined

function text(value: ArrowCell): string {
  if (value === null || value === undefined) return ''

  const asString = z.string().safeParse(value)

  if (asString.success) return asString.data

  const asBigint = z.bigint().safeParse(value)

  if (asBigint.success) return asBigint.data.toString()

  const asNumber = z.number().safeParse(value)

  if (asNumber.success)
    return Number.isFinite(asNumber.data) ? String(asNumber.data) : ''

  const asBoolean = z.boolean().safeParse(value)

  if (asBoolean.success) return asBoolean.data ? 'true' : 'false'

  if (value instanceof Date) return value.toISOString()

  if (value instanceof Uint8Array) return ''

  return value.toString()
}

function cell(
  arrow: Arrow,
  type: arrowTypes.DataType,
  value: ArrowCell,
): string {
  if (value === null || value === undefined) return ''

  if (arrow.DataType.isDate(type) || arrow.DataType.isTimestamp(type)) {
    const instant = new Date(Number(value))

    if (Number.isNaN(instant.getTime())) return ''

    return arrow.DataType.isDate(type)
      ? instant.toISOString().slice(0, 10)
      : instant.toISOString()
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
    loadParquet(),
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
      `The file has ${table.numRows.toLocaleString()} rows; one import takes up to ${limits.rows.toLocaleString()}. Filter the file to the rows you need first and import that.`,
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
