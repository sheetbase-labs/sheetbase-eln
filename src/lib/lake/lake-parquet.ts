import type * as arrowTypes from 'apache-arrow'
import type * as parquetTypes from 'parquet-wasm/esm'
import { z } from 'zod'

export type LakeType =
  'int64' | 'float64' | 'varchar' | 'boolean' | 'date' | 'timestamptz'

export interface LakeColumn {
  name: string
  type: LakeType
}

export interface LakeColumnStats {
  valueCount: number
  nullCount: number

  min: string | null
  max: string | null
  containsNaN: boolean | null
}

export interface LakeParquetFile {
  bytes: Uint8Array
  recordCount: number

  footerSize: number
  stats: LakeColumnStats[]
}

export const LAKE_FILE_ROWS = 250_000

export type LakeCell = string | number | bigint | boolean | Date | null

type Arrow = typeof arrowTypes

const cellSchema = z.union([z.string(), z.number(), z.bigint(), z.boolean()])

function lakeCell<Value>(value: Value): LakeCell {
  if (value === null || value === undefined) return null

  if (value instanceof Date) return value

  const parsed = cellSchema.safeParse(value)

  return parsed.success ? parsed.data : null
}

function toBigInt(value: LakeCell): bigint | null {
  if (value === null || value === '') return null

  try {
    return BigInt(value instanceof Date ? value.getTime() : value)
  } catch {
    const n = Number(value)

    return Number.isFinite(n) ? BigInt(Math.trunc(n)) : null
  }
}

function toNumber(value: LakeCell): number | null {
  if (value === null || value === '') return null
  const n = Number(value)

  return Number.isNaN(n) ? null : n
}

function toDate(value: LakeCell): Date | null {
  if (value === null || value === '') return null
  const d = value instanceof Date ? value : new Date(String(value))

  return Number.isNaN(d.getTime()) ? null : d
}

function toMicros(value: LakeCell): bigint | null {
  if (value === null || value === '') return null
  const text = value instanceof Date ? value.toISOString() : String(value)
  const ms = Date.parse(text)

  if (Number.isNaN(ms)) return null
  const fraction = /\.(\d{1,6})(?!\d)/.exec(text)?.[1]
  const extraMicros = fraction ? Number(fraction.padEnd(6, '0').slice(3)) : 0

  return BigInt(ms) * 1000n + BigInt(extraMicros)
}

function micros(value: bigint): string {
  const ms = Number(value / 1000n)
  const rest = Number(((value % 1000n) + 1000n) % 1000n)
  const date = new Date(ms)
  const pad = (part: number, width = 2) => String(part).padStart(width, '0')

  const base =
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` +
    ` ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`

  const fraction = pad(date.getUTCMilliseconds(), 3) + pad(rest, 3)

  return `${base}.${fraction}+00`
}

function vectorFor(arrow: Arrow, column: LakeColumn, raw: LakeCell[]) {
  switch (column.type) {
    case 'int64':
      return arrow.vectorFromArray(raw.map(toBigInt), new arrow.Int64())
    case 'float64':
      return arrow.vectorFromArray(raw.map(toNumber), new arrow.Float64())
    case 'boolean':
      return arrow.vectorFromArray(
        raw.map((v) => (v === null ? null : v === true)),
        new arrow.Bool(),
      )
    case 'date':
      return arrow.vectorFromArray(raw.map(toDate), new arrow.DateDay())
    case 'timestamptz': {
      const values = new BigInt64Array(raw.length)
      const valid = new Uint8Array(Math.ceil(raw.length / 8))
      let nulls = 0
      raw.forEach((v, i) => {
        const t = toMicros(v)

        if (t === null) nulls++
        else {
          values[i] = t
          valid[i >> 3] |= 1 << (i & 7)
        }
      })

      return arrow.makeVector(
        arrow.makeData({
          type: new arrow.TimestampMicrosecond('UTC'),
          length: raw.length,
          nullCount: nulls,
          data: values,
          nullBitmap: nulls ? valid : undefined,
        }),
      )
    }

    default:
      return arrow.vectorFromArray(
        raw.map((v) => (v === null ? null : String(v))),
        new arrow.Utf8(),
      )
  }
}

function statsFor(column: LakeColumn, raw: LakeCell[]): LakeColumnStats {
  let valueCount = 0
  let min: number | bigint | null = null
  let max: number | bigint | null = null
  let containsNaN = false

  for (const v of raw) {
    let x: number | bigint | null = null

    switch (column.type) {
      case 'int64':
        x = toBigInt(v)
        break
      case 'float64':
        x = toNumber(v)
        break
      case 'boolean':
        x = v === null ? null : v === true ? 1 : 0
        break
      case 'date': {
        const d = toDate(v)
        x = d === null ? null : Math.floor(d.getTime() / 86_400_000)
        break
      }

      case 'timestamptz':
        x = toMicros(v)
        break
      default:
        x = v === null ? null : 0
    }

    if (x === null) continue
    valueCount++

    if (Number.isNaN(x)) {
      containsNaN = true
      continue
    }

    if (min === null || x < min) min = x

    if (max === null || x > max) max = x
  }

  const nullCount = raw.length - valueCount

  const text = (x: number | bigint | null): string | null => {
    if (x === null || column.type === 'varchar') return null

    switch (column.type) {
      case 'date':
        return new Date(Number(x) * 86_400_000).toISOString().slice(0, 10)
      case 'timestamptz':
        return micros(BigInt(x))
      case 'float64':
        return String(x)
      default:
        return String(x)
    }
  }

  return {
    valueCount,
    nullCount,
    min: text(min),
    max: text(max),
    containsNaN: column.type === 'float64' ? containsNaN : null,
  }
}

// Each column carries its position as a Parquet field id, so Iceberg readers
// find the column by id as well as by name.
function tableFromVectors(
  arrow: Arrow,
  vectors: ReadonlyMap<string, arrowTypes.Vector>,
): arrowTypes.Table {
  const asArrays = arrow.tableFromArrays

  // SAFETY: each value is an Arrow vector, whose `data` is what `tableFromArrays` builds a column from.
  const plain = (
    asArrays as (input: Record<string, arrowTypes.Vector>) => arrowTypes.Table
  )(Object.fromEntries(vectors))

  const fields = plain.schema.fields.map(
    (field, i) =>
      new arrow.Field(
        field.name,
        field.type,
        true,
        new Map([['PARQUET:field_id', String(i + 1)]]),
      ),
  )

  return new arrow.Table(new arrow.Schema(fields), plain.batches)
}

// The production server bundle has no copy of the Parquet engine's `.wasm`
// file, so the engine is started from the installed package instead of from
// beside the bundle (which is where `parquet-wasm/node` looks, and fails).
let parquetReady: Promise<typeof parquetTypes> | undefined

export function loadParquet() {
  parquetReady ??= (async () => {
    const [{ createRequire }, { readFile }, { join }, parquet] =
      await Promise.all([
        import('node:module'),
        import('node:fs/promises'),
        import('node:path'),
        import('parquet-wasm/esm'),
      ])

    const wasm = createRequire(join(process.cwd(), 'package.json')).resolve(
      'parquet-wasm/esm/parquet_wasm_bg.wasm',
    )

    await parquet.default({ module_or_path: await readFile(wasm) })

    return parquet
  })()

  return parquetReady
}

export async function writeLakeParquet(
  columns: LakeColumn[],
  rows: unknown[][],
): Promise<LakeParquetFile> {
  const [arrow, parquet] = await Promise.all([
    import('apache-arrow'),
    loadParquet(),
  ])

  const cells = columns.map((_, i) => rows.map((row) => lakeCell(row[i])))

  const vectors = new Map<string, arrowTypes.Vector>()
  columns.forEach((column, i) => {
    vectors.set(column.name, vectorFor(arrow, column, cells[i]))
  })

  const table = tableFromVectors(arrow, vectors)

  const wasmTable = parquet.Table.fromIPCStream(
    arrow.tableToIPC(table, 'stream'),
  )

  const props = new parquet.WriterPropertiesBuilder()
    .setCompression(parquet.Compression.SNAPPY)
    .build()

  const bytes = parquet.writeParquet(wasmTable, props)

  const tail = new DataView(
    bytes.buffer,
    bytes.byteOffset + bytes.length - 8,
    8,
  )

  return {
    bytes,
    recordCount: rows.length,
    footerSize: tail.getUint32(0, true),
    stats: columns.map((column, i) => statsFor(column, cells[i])),
  }
}
