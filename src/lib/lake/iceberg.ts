import { createHash } from 'node:crypto'

import { avroFile, avroLong, avroOptionalLong, avroString } from './avro'
import type { LakeColumn, LakeType } from './lake-parquet'

// Iceberg metadata for one open table, built from what the DuckLake catalogue
// already knows. The Parquet files are the same files; this adds the manifests
// and table metadata that Iceberg readers (PyIceberg, Trino, Spark, DuckDB)
// look for. Every DuckLake snapshot that changed the table's files becomes an
// Iceberg snapshot, so time travel and "who saved it" survive.

export interface IcebergFile {
  // Where a reader fetches the Parquet file from.
  url: string
  recordCount: number
  sizeBytes: number
  beginSnapshot: number
  endSnapshot: number | null
}

export interface IcebergSnapshotInfo {
  time: Date
  author: string | null
  message: string | null
  info: string | null
}

export interface IcebergInput {
  tableUuid: string
  tableId: number

  // Where the table's metadata files are served, no trailing slash.
  metadataUrl: string
  location: string
  columns: LakeColumn[]
  columnDocs: Array<string | null>
  comment: string | null
  // Extra table properties readers can rely on (the kind of table, its key).
  properties?: Record<string, string>
  files: IcebergFile[]
  snapshots: Map<number, IcebergSnapshotInfo>
}

export interface IcebergOutput {
  // File name (under the metadata folder) and bytes, in the order they were made.
  files: Array<{ name: string; bytes: Buffer }>
  metadataName: string
}

const ICEBERG_TYPES: Record<LakeType, string> = {
  int64: 'long',
  float64: 'double',
  varchar: 'string',
  boolean: 'boolean',
  date: 'date',
  timestamptz: 'timestamptz',
}

const MANIFEST_ENTRY = JSON.stringify({
  type: 'record',
  name: 'manifest_entry',
  fields: [
    { name: 'status', type: 'int', 'field-id': 0 },
    {
      name: 'snapshot_id',
      type: ['null', 'long'],
      default: null,
      'field-id': 1,
    },
    {
      name: 'sequence_number',
      type: ['null', 'long'],
      default: null,
      'field-id': 3,
    },
    {
      name: 'file_sequence_number',
      type: ['null', 'long'],
      default: null,
      'field-id': 4,
    },
    {
      name: 'data_file',
      'field-id': 2,
      type: {
        type: 'record',
        name: 'r2',
        fields: [
          { name: 'content', type: 'int', 'field-id': 134 },
          { name: 'file_path', type: 'string', 'field-id': 100 },
          { name: 'file_format', type: 'string', 'field-id': 101 },
          {
            name: 'partition',
            'field-id': 102,
            type: { type: 'record', name: 'r102', fields: [] },
          },
          { name: 'record_count', type: 'long', 'field-id': 103 },
          { name: 'file_size_in_bytes', type: 'long', 'field-id': 104 },
        ],
      },
    },
  ],
})

const MANIFEST_FILE = JSON.stringify({
  type: 'record',
  name: 'manifest_file',
  fields: [
    { name: 'manifest_path', type: 'string', 'field-id': 500 },
    { name: 'manifest_length', type: 'long', 'field-id': 501 },
    { name: 'partition_spec_id', type: 'int', 'field-id': 502 },
    { name: 'content', type: 'int', 'field-id': 517 },
    { name: 'sequence_number', type: 'long', 'field-id': 515 },
    { name: 'min_sequence_number', type: 'long', 'field-id': 516 },
    { name: 'added_snapshot_id', type: 'long', 'field-id': 503 },
    { name: 'added_files_count', type: 'int', 'field-id': 504 },
    { name: 'existing_files_count', type: 'int', 'field-id': 505 },
    { name: 'deleted_files_count', type: 'int', 'field-id': 506 },
    { name: 'added_rows_count', type: 'long', 'field-id': 512 },
    { name: 'existing_rows_count', type: 'long', 'field-id': 513 },
    { name: 'deleted_rows_count', type: 'long', 'field-id': 514 },
  ],
})

interface IcebergField {
  id: number
  name: string
  required: boolean
  type: string
  doc?: string
}

export function icebergSchema(
  columns: LakeColumn[],
  docs: Array<string | null>,
) {
  const fields = columns.map((c, i) => {
    const field: IcebergField = {
      id: i + 1,
      name: c.name,
      required: false,
      type: ICEBERG_TYPES[c.type],
    }

    const doc = docs[i]

    if (doc) field.doc = doc

    return field
  })

  return { type: 'struct', 'schema-id': 0, fields }
}

function manifestEntry(
  file: IcebergFile,
  snapshotId: number,
  sequence: number,
): Buffer {
  return Buffer.concat([
    avroLong(1),
    avroOptionalLong(snapshotId),
    avroOptionalLong(sequence),
    avroOptionalLong(sequence),
    avroLong(0),
    avroString(file.url),
    avroString('PARQUET'),
    avroLong(file.recordCount),
    avroLong(file.sizeBytes),
  ])
}

function manifestFile(input: {
  path: string
  length: number
  sequence: number
  snapshotId: number
  files: number
  rows: number
}): Buffer {
  return Buffer.concat([
    avroString(input.path),
    avroLong(input.length),
    avroLong(0),
    avroLong(0),
    avroLong(input.sequence),
    avroLong(input.sequence),
    avroLong(input.snapshotId),
    avroLong(input.files),
    avroLong(0),
    avroLong(0),
    avroLong(input.rows),
    avroLong(0),
    avroLong(0),
  ])
}

interface IcebergSnapshotEntry {
  'snapshot-id': number
  'parent-snapshot-id'?: number
  'sequence-number': number
  'timestamp-ms': number
  'manifest-list': string
  summary: Record<string, string>
  'schema-id': number
}

interface IcebergTableMetadata {
  'format-version': number
  'table-uuid': string
  location: string
  'last-sequence-number': number
  'last-updated-ms': number
  'last-column-id': number
  'current-schema-id': number
  schemas: Array<ReturnType<typeof icebergSchema>>
  'default-spec-id': number
  'partition-specs': Array<{ 'spec-id': number; fields: string[] }>
  'last-partition-id': number
  'default-sort-order-id': number
  'sort-orders': Array<{ 'order-id': number; fields: string[] }>
  properties: Record<string, string>
  'current-snapshot-id': number
  snapshots: IcebergSnapshotEntry[]
  'snapshot-log': Array<{ 'timestamp-ms': number; 'snapshot-id': number }>
  'metadata-log': string[]
  refs?: Record<string, { 'snapshot-id': number; type: 'branch' }>
}

interface BuiltSnapshot {
  id: number
  sequence: number
  time: number
  listName: string
  summary: Record<string, string>
  parent: number | null
}

function snapshotSummary(
  live: IcebergFile[],
  rows: number,
  previousId: number | null,
  info: IcebergSnapshotInfo | undefined,
): Record<string, string> {
  const summary = new Map<string, string>([
    ['operation', previousId === null ? 'append' : 'overwrite'],
    ['added-data-files', String(live.length)],
    ['added-records', String(rows)],
    ['total-data-files', String(live.length)],
    ['total-records', String(rows)],
  ])

  // Who saved the version, and the commit text, ride along so a reader that
  // only speaks Iceberg can still tell saved versions apart.
  if (info?.author) summary.set('sheetbase.author', info.author)

  if (info?.message) summary.set('sheetbase.message', info.message)

  if (info?.info) summary.set('sheetbase.info', info.info)

  return Object.fromEntries(summary)
}

export function buildIceberg(input: IcebergInput): IcebergOutput {
  const boundaries = [
    ...new Set(
      input.files.flatMap((f) =>
        f.endSnapshot === null
          ? [f.beginSnapshot]
          : [f.beginSnapshot, f.endSnapshot],
      ),
    ),
  ].sort((a, b) => a - b)

  const schema = icebergSchema(input.columns, input.columnDocs)
  const partitionFields: string[] = []
  const out: IcebergOutput['files'] = []
  const built: BuiltSnapshot[] = []
  let previous = ''
  let previousId: number | null = null
  let lastTime = 0

  for (const at of boundaries) {
    const live = input.files.filter(
      (f) =>
        f.beginSnapshot <= at && (f.endSnapshot === null || f.endSnapshot > at),
    )

    const key = live.map((f) => f.url).join('\n')

    if (key === previous && built.length > 0) continue
    previous = key

    const sequence = built.length + 1
    const info = input.snapshots.get(at)
    lastTime = Math.max(lastTime, info?.time.getTime() ?? lastTime)

    const rows = live.reduce((n, f) => n + f.recordCount, 0)
    const stem = `snap-${at}-t${input.tableId}`

    const manifest = avroFile({
      schema: MANIFEST_ENTRY,
      metadata: [
        ['schema', JSON.stringify(schema)],
        ['schema-id', '0'],
        ['partition-spec', JSON.stringify(partitionFields)],
        ['partition-spec-id', '0'],
        ['format-version', '2'],
        ['content', 'data'],
      ],
      records: live.map((f) => manifestEntry(f, at, sequence)),
    })

    out.push({ name: `${stem}-m0.avro`, bytes: manifest })

    const list = avroFile({
      schema: MANIFEST_FILE,
      metadata: [
        ['snapshot-id', String(at)],
        [
          'parent-snapshot-id',
          previousId === null ? 'null' : String(previousId),
        ],
        ['sequence-number', String(sequence)],
        ['format-version', '2'],
      ],
      records: [
        manifestFile({
          path: `${input.metadataUrl}/${stem}-m0.avro`,
          length: manifest.length,
          sequence,
          snapshotId: at,
          files: live.length,
          rows,
        }),
      ],
    })

    out.push({ name: `${stem}.avro`, bytes: list })

    built.push({
      id: at,
      sequence,
      time: lastTime,
      listName: `${stem}.avro`,
      summary: snapshotSummary(live, rows, previousId, info),
      parent: previousId,
    })
    previousId = at
  }

  const current = built.at(-1)

  const properties = new Map<string, string>([
    ['write.format.default', 'parquet'],
    ['sheetbase.read-only', 'true'],
  ])

  if (input.comment) properties.set('comment', input.comment)

  for (const [k, v] of Object.entries(input.properties ?? {}))
    properties.set(k, v)

  const snapshots = built.map((b) => {
    const snapshot: IcebergSnapshotEntry = {
      'snapshot-id': b.id,
      'sequence-number': b.sequence,
      'timestamp-ms': b.time,
      'manifest-list': `${input.metadataUrl}/${b.listName}`,
      summary: b.summary,
      'schema-id': 0,
    }

    if (b.parent !== null) snapshot['parent-snapshot-id'] = b.parent

    return snapshot
  })

  const metadata: IcebergTableMetadata = {
    'format-version': 2,
    'table-uuid': input.tableUuid,
    location: input.location,
    'last-sequence-number': built.length,
    'last-updated-ms': lastTime,
    'last-column-id': input.columns.length,
    'current-schema-id': 0,
    schemas: [schema],
    'default-spec-id': 0,
    'partition-specs': [{ 'spec-id': 0, fields: partitionFields }],
    'last-partition-id': 999,
    'default-sort-order-id': 0,
    'sort-orders': [{ 'order-id': 0, fields: [] }],
    properties: Object.fromEntries(properties),
    'current-snapshot-id': current?.id ?? -1,
    snapshots,
    'snapshot-log': built.map((b) => ({
      'timestamp-ms': b.time,
      'snapshot-id': b.id,
    })),
    'metadata-log': [],
  }

  if (current) {
    metadata.refs = { main: { 'snapshot-id': current.id, type: 'branch' } }
  }

  const json = JSON.stringify(metadata)

  const metadataName = `${String(built.length).padStart(5, '0')}-${createHash('sha256').update(json).digest('hex').slice(0, 16)}.metadata.json`

  out.push({ name: metadataName, bytes: Buffer.from(json, 'utf8') })

  return { files: out, metadataName }
}
