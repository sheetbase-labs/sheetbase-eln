import { describe, expect, it } from 'vitest'

import { avroFile, avroLong, avroOptionalLong } from './avro'
import { buildIceberg } from './iceberg'
import type { IcebergInput } from './iceberg'

const input: IcebergInput = {
  tableUuid: '11111111-1111-4111-8111-111111111111',
  tableId: 7,
  metadataUrl: 'https://lab.test/api/lake/files/ws/iceberg/titres/metadata',
  location: 'https://lab.test/api/lake/files/ws/iceberg/titres',
  columns: [
    { name: 'row_id', type: 'varchar' },
    { name: 'titre', type: 'float64' },
    { name: 'taken', type: 'timestamptz' },
  ],
  columnDocs: ['Row', 'Titre | unit: cp/mL', null],
  comment: 'Saved versions of Titres.',
  properties: {
    'sheetbase.kind': 'dataset',
    'sheetbase.primary-key': 'row_id',
  },
  files: [
    {
      url: 'https://lab.test/api/lake/files/ws/main/titres/a.parquet',
      recordCount: 3,
      sizeBytes: 900,
      beginSnapshot: 10,
      endSnapshot: 12,
    },
    {
      url: 'https://lab.test/api/lake/files/ws/main/titres/b.parquet',
      recordCount: 5,
      sizeBytes: 1200,
      beginSnapshot: 12,
      endSnapshot: null,
    },
  ],
  snapshots: new Map([
    [
      10,
      {
        time: new Date('2026-12-01T10:00:00Z'),
        author: 'Ana Analyst',
        message: 'Saved version "first"',
        info: null,
      },
    ],
    [
      12,
      {
        time: new Date('2026-12-02T10:00:00Z'),
        author: 'Sam Scientist',
        message: 'Saved version "second"',
        info: null,
      },
    ],
  ]),
}

describe('Iceberg metadata', () => {
  const built = buildIceberg(input)

  const metadata = JSON.parse(
    built.files.find((f) => f.name === built.metadataName)!.bytes.toString(),
  )

  it('makes one Iceberg snapshot for each change of the files', () => {
    expect(
      metadata.snapshots.map(
        (s: { 'snapshot-id': number }) => s['snapshot-id'],
      ),
    ).toEqual([10, 12])
    expect(metadata['current-snapshot-id']).toBe(12)
    expect(metadata.snapshots[1]['parent-snapshot-id']).toBe(10)
    expect(metadata['last-sequence-number']).toBe(2)
  })

  it('says who saved each version and what it holds', () => {
    expect(metadata.snapshots[0].summary).toMatchObject({
      'sheetbase.author': 'Ana Analyst',
      'total-records': '3',
    })
    expect(metadata.snapshots[1].summary['sheetbase.author']).toBe(
      'Sam Scientist',
    )
  })

  it('numbers columns from 1 and keeps their meaning as documentation', () => {
    expect(metadata.schemas[0].fields).toEqual([
      { id: 1, name: 'row_id', required: false, type: 'string', doc: 'Row' },
      {
        id: 2,
        name: 'titre',
        required: false,
        type: 'double',
        doc: 'Titre | unit: cp/mL',
      },
      { id: 3, name: 'taken', required: false, type: 'timestamptz' },
    ])
    expect(metadata.properties.comment).toBe('Saved versions of Titres.')
    // What a Phlo or dlt source reads to treat the table right.
    expect(metadata.properties['sheetbase.kind']).toBe('dataset')
    expect(metadata.properties['sheetbase.primary-key']).toBe('row_id')
  })

  it('names every file by what it describes, so a second pass can skip them', () => {
    expect(built.files.map((f) => f.name).slice(0, 4)).toEqual([
      'snap-10-t7-m0.avro',
      'snap-10-t7.avro',
      'snap-12-t7-m0.avro',
      'snap-12-t7.avro',
    ])
    expect(buildIceberg(input).metadataName).toBe(built.metadataName)
  })

  it('writes manifests as Avro container files', () => {
    for (const file of built.files.filter((f) => f.name.endsWith('.avro'))) {
      expect([...file.bytes.subarray(0, 4)]).toEqual([0x4f, 0x62, 0x6a, 0x01])
    }
  })
})

describe('Avro writer', () => {
  it('writes a header with the schema and a block of records', () => {
    const file = avroFile({
      schema: '{"type":"long"}',
      metadata: [['note', 'x']],
      records: [
        Buffer.concat([avroLong(1), avroOptionalLong(5)]),
        Buffer.concat([avroLong(-2), avroOptionalLong(null)]),
      ],
      sync: Buffer.alloc(16, 1),
    })

    const text = file.toString('latin1')
    expect(text).toContain('avro.schema')
    expect(text).toContain('avro.codec')

    // A block of two records, five bytes: 1 -> 0x02, optional branch 1 -> 0x02,
    // 5 -> 0x0a; -2 -> 0x03, optional branch 0 -> 0x00.
    const tail = [...file.subarray(file.length - 16 - 7, file.length - 16)]
    expect(tail).toEqual([0x04, 0x0a, 0x02, 0x02, 0x0a, 0x03, 0x00])
  })

  it('writes whole numbers in zigzag form', () => {
    expect([...avroLong(0)]).toEqual([0])
    expect([...avroLong(-1)]).toEqual([1])
    expect([...avroLong(64)]).toEqual([0x80, 0x01])
  })
})
