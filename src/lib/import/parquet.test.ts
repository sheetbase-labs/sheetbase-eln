import { describe, expect, it } from 'vitest'
import * as arrow from 'apache-arrow'
import * as parquet from 'parquet-wasm/node'

import { parseImportBytes, ImportParseError } from '../import-parse'
import { linkIdentifierKey, mapImportSheet } from '../import-mapping'
import type { ImportColumnMapping, ImportTargetField } from '../import-mapping'
import { headerWithUnit, isParquetBytes, unitFromComment } from './parquet'

function parquetFile(
  columns: Array<{
    name: string
    type: arrowTypesLike
    values: unknown[]
    metadata?: Record<string, string>
  }>,
): Uint8Array {
  const fields = columns.map(
    (column) =>
      new arrow.Field(
        column.name,
        column.type,
        true,
        new Map(Object.entries(column.metadata ?? {})),
      ),
  )

  const children = columns.map((column, i) =>
    arrow.vectorFromArray(column.values, fields[i]?.type),
  )

  const table = new arrow.Table(
    new arrow.Schema(fields),
    new arrow.RecordBatch(
      new arrow.Schema(fields),
      arrow.makeData({
        type: new arrow.Struct(fields),
        length: columns[0]?.values.length ?? 0,
        children: children.map((vector) => vector.data[0]),
      }),
    ),
  )

  return parquet.writeParquet(
    parquet.Table.fromIPCStream(arrow.tableToIPC(table, 'stream')),
    new parquet.WriterPropertiesBuilder().build(),
  )
}

type arrowTypesLike = arrow.DataType

const massField: ImportTargetField = {
  id: 'mass',
  label: 'Mass',
  logicalType: 'decimal',
  nullable: true,
  unit: 'g',
  kind: 'dataset-field',
}

const speciesField: ImportTargetField = {
  id: 'species',
  label: 'Species',
  logicalType: 'category',
  nullable: true,
  options: [
    { id: 'o1', key: 'mouse', label: 'Mouse' },
    { id: 'o2', key: 'rat', label: 'Rat' },
  ],
  kind: 'dataset-field',
}

describe('Parquet import', () => {
  it('recognises a Parquet file by its magic bytes', async () => {
    const bytes = parquetFile([
      { name: 'a', type: new arrow.Utf8(), values: ['x'] },
    ])

    expect(isParquetBytes(bytes)).toBe(true)
    expect(isParquetBytes(new Uint8Array([1, 2, 3]))).toBe(false)
  })

  it('reads columns, types and every row, with the unit in the header', async () => {
    const bytes = parquetFile([
      {
        name: 'Mass',
        type: new arrow.Float64(),
        values: [1.5, 2.25, null],
        metadata: { unit: 'mg' },
      },
      { name: 'Count', type: new arrow.Int64(), values: [1n, 2n, 3n] },
      {
        name: 'Species',
        type: new arrow.Utf8(),
        values: ['Mouse', 'Rat', 'Cat'],
      },
      {
        name: 'Taken',
        type: new arrow.DateMillisecond(),
        values: [Date.UTC(2026, 11, 1), Date.UTC(2026, 11, 2), null],
      },
      { name: 'Ok', type: new arrow.Bool(), values: [true, false, true] },
    ])

    const preview = await parseImportBytes(new Uint8Array(bytes).buffer, {
      fileName: 'weights.parquet',
    })

    const sheet = preview.sheets[0]

    expect(preview.format).toBe('parquet')
    expect(sheet.headers).toEqual([
      'Mass (mg)',
      'Count',
      'Species',
      'Taken',
      'Ok',
    ])
    expect(sheet.rows).toHaveLength(3)
    expect(sheet.rows[0]).toMatchObject({
      'Mass (mg)': '1.5',
      Count: '1',
      Taken: '2026-12-01',
      Ok: 'true',
    })
    expect(sheet.rows[2]?.['Mass (mg)']).toBe('')
  })

  it('applies the same unit and term checks as a CSV import', async () => {
    const bytes = parquetFile([
      {
        name: 'Mass',
        type: new arrow.Float64(),
        values: [1500, 2000],
        metadata: { unit: 'mg' },
      },
      { name: 'Species', type: new arrow.Utf8(), values: ['Mouse', 'Cat'] },
    ])

    const { sheets } = await parseImportBytes(new Uint8Array(bytes).buffer, {
      fileName: 'x.parquet',
    })

    const sheet = sheets[0]

    const mappings: ImportColumnMapping[] = [
      { source: 'Mass (mg)', kind: 'field', field: massField },
      { source: 'Species', kind: 'field', field: speciesField },
    ]

    const mapped = mapImportSheet(sheet, mappings, 'v1')

    // 1500 mg is stored as 1.5 g; "Cat" is not in the list and is reported on its row.
    expect(mapped.rows[0]?.values['mass']).toBe('1500 mg')
    expect(
      mapped.errors.some(
        (error) => error.row === 2 && error.fieldId === 'species',
      ),
    ).toBe(true)
  })

  it('refuses a column whose unit cannot convert, never drops it', async () => {
    const bytes = parquetFile([
      {
        name: 'Mass',
        type: new arrow.Float64(),
        values: [1],
        metadata: { unit: 'mL' },
      },
    ])

    const { sheets } = await parseImportBytes(new Uint8Array(bytes).buffer, {
      fileName: 'x.parquet',
    })

    const mapped = mapImportSheet(
      sheets[0],
      [{ source: 'Mass (mL)', kind: 'field', field: massField }],
      'v1',
    )

    expect(mapped.errors).toHaveLength(1)
    expect(mapped.errors[0]?.message).toMatch(/mL/)
  })

  it('names a cut-short file in plain words', async () => {
    await expect(
      parseImportBytes(new Uint8Array([80, 65, 82, 49, 0, 0]).buffer, {
        fileName: 'broken.parquet',
      }),
    ).rejects.toBeInstanceOf(ImportParseError)
  })

  it('keeps a unit already written in the name', () => {
    expect(headerWithUnit('Mass (g)', new Map([['unit', 'mg']]))).toBe(
      'Mass (g)',
    )
    expect(headerWithUnit('Mass', new Map([['ucum', 'mg']]))).toBe('Mass (mg)')
  })
})

describe('Parquet link columns', () => {
  const sampleField: ImportTargetField = {
    id: 'sample',
    label: 'Sample',
    logicalType: 'reference',
    nullable: true,
    kind: 'dataset-field',
  }

  it('looks identifiers up and reports an unknown one on its row', async () => {
    const bytes = parquetFile([
      { name: 'Sample', type: new arrow.Utf8(), values: ['SMP-1', 'smp-9'] },
    ])

    const { sheets } = await parseImportBytes(new Uint8Array(bytes).buffer, {
      fileName: 'x.parquet',
    })

    const known = new Map([[linkIdentifierKey('SMP-1'), 'rec-1']])

    const mapped = mapImportSheet(
      sheets[0],
      [{ source: 'Sample', kind: 'field', field: sampleField }],
      'v1',
      () => 'row',
      known,
    )

    expect(mapped.rows[0]?.values['sample']).toBe('rec-1')
    expect(mapped.errors).toEqual([
      expect.objectContaining({ row: 2, code: 'unknown_record' }),
    ])
    expect(mapped.rows).toHaveLength(2)
  })
})

describe('unit in a column comment', () => {
  it('reads the unit a Sheetbase lake column writes', () => {
    expect(unitFromComment('Mass | unit: mg (UCUM mg) | weighed')).toBe('mg')
    expect(unitFromComment('Mass | unit: mg')).toBe('mg')
    expect(unitFromComment('Weighed. Unit: mg (UCUM mg).')).toBe('mg')
    expect(unitFromComment('Just a note')).toBeNull()
    expect(unitFromComment(null)).toBeNull()
  })
})
