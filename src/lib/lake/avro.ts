import { randomBytes } from 'node:crypto'

// The few Avro pieces Iceberg metadata files need, written as an Avro object
// container file with no compression. Records are encoded by the caller with
// these helpers, in the order their schema lists the fields.

export function avroLong(value: bigint | number): Buffer {
  const signed = BigInt.asIntN(64, BigInt(value))
  let rest = BigInt.asUintN(64, (signed << 1n) ^ (signed >> 63n))
  const bytes: number[] = []

  while (rest >= 0x80n) {
    bytes.push(Number(rest & 0x7fn) | 0x80)
    rest >>= 7n
  }

  bytes.push(Number(rest))

  return Buffer.from(bytes)
}

export function avroString(value: string): Buffer {
  const text = Buffer.from(value, 'utf8')

  return Buffer.concat([avroLong(text.length), text])
}

// A field that may be null: branch 0 is null, branch 1 holds the number.
export function avroOptionalLong(value: number | null): Buffer {
  return value === null
    ? avroLong(0)
    : Buffer.concat([avroLong(1), avroLong(value)])
}

export function avroFile(input: {
  // The schema as JSON text, exactly as it is embedded in the file.
  schema: string
  metadata: Array<[string, string]>
  records: Buffer[]
  sync?: Buffer
}): Buffer {
  const sync = input.sync ?? randomBytes(16)

  const meta: Array<[string, string]> = [
    ['avro.schema', input.schema],
    ['avro.codec', 'null'],
    ...input.metadata,
  ]

  const header = [
    Buffer.from([0x4f, 0x62, 0x6a, 0x01]),
    avroLong(meta.length),
    ...meta.flatMap(([key, value]) => [avroString(key), avroString(value)]),
    avroLong(0),
    sync,
  ]

  if (input.records.length === 0) return Buffer.concat(header)

  const body = Buffer.concat(input.records)

  return Buffer.concat([
    ...header,
    avroLong(input.records.length),
    avroLong(body.length),
    body,
    sync,
  ])
}
