import { describe, expect, it } from 'vitest'

import {
  columnKeyFromName,
  columnNameFromHeader,
  inferColumnType,
  inferImportColumns,
  splitLimitColumns,
} from './import-infer'

const rows = [
  {
    Well: 'A1',
    'Sample ID': '0412',
    'Read time': '2026-10-28T14:02:00',
    'Signal (RFU)': '18231.4',
    'Conc [nM]': '0.5',
    Replicate: '1',
    Passed: 'yes',
    Day: '2026-10-28',
    Notes: '',
  },
  {
    Well: 'A2',
    'Sample ID': '0413',
    'Read time': '2026-10-28T14:03:00',
    'Signal (RFU)': '1.8e4',
    'Conc [nM]': '1',
    Replicate: '2',
    Passed: 'no',
    Day: '2026-10-29',
    Notes: '',
  },
]

describe('inferImportColumns', () => {
  const columns = inferImportColumns(Object.keys(rows[0]), rows)
  const by = (source: string) => columns.find((item) => item.source === source)!

  it('reads types from the values', () => {
    expect(by('Well').type).toBe('well')
    expect(by('Read time').type).toBe('timestamp')
    expect(by('Signal (RFU)').type).toBe('decimal')
    expect(by('Conc [nM]').type).toBe('decimal')
    expect(by('Replicate').type).toBe('integer')
    expect(by('Passed').type).toBe('boolean')
    expect(by('Day').type).toBe('date')
  })

  it('does not take a sample code such as S1 for a well position', () => {
    const codes = ['S1', 'S2', 'S3'].map((value) => ({ Sample: value }))
    const [column] = inferImportColumns(['Sample'], codes)

    expect(column.type).toBe('text')
    expect(inferColumnType(['S1', 'S2', 'S3'])).toBe('text')
    expect(inferColumnType(['A1', 'B1', 'C1'], 'Sample')).toBe('text')
    expect(inferColumnType(['S1', 'S2'], 'Well')).toBe('well')
    expect(inferColumnType(['A1', 'B1', 'C1'])).toBe('well')
  })

  it('keeps identifiers with leading zeros as text', () => {
    expect(by('Sample ID').type).toBe('text')
  })

  it('reads a unit from the header for numbers only', () => {
    expect(by('Signal (RFU)')).toMatchObject({ name: 'Signal', unit: 'RFU' })
    expect(by('Conc [nM]')).toMatchObject({ name: 'Conc', unit: 'nM' })
    expect(by('Well').unit).toBeNull()
  })

  it('leaves out a column that is empty throughout', () => {
    expect(by('Notes').keep).toBe(false)
    expect(by('Notes').emptyCount).toBe(2)
    expect(by('Well').keep).toBe(true)
  })

  it('gives each column a unique machine key', () => {
    const dup = inferImportColumns(
      ['Signal (A)', 'Signal (B)', '2nd read'],
      [{ 'Signal (A)': '1', 'Signal (B)': '2', '2nd read': '3' }],
    )

    expect(dup.map((item) => item.key)).toEqual([
      'signal',
      'signal_2',
      'c_2nd_read',
    ])
  })

  it('falls back to text when types are mixed', () => {
    const mixed = inferImportColumns(['x'], [{ x: '1' }, { x: 'high' }])
    expect(mixed[0].type).toBe('text')
  })

  it('treats a big whole number as a decimal, not an integer', () => {
    const big = inferImportColumns(['n'], [{ n: '123456789012345678901' }])
    expect(big[0].type).toBe('decimal')
  })
})

describe('names and keys', () => {
  it('names a blank header by its position', () => {
    expect(columnNameFromHeader('', 3)).toBe('Column 4')
  })
  it('makes a key that starts with a letter', () => {
    expect(columnKeyFromName('1st pass', new Set())).toBe('c_1st_pass')
    expect(columnKeyFromName('Viability %', new Set())).toBe('viability')
  })
})

describe('results at a limit', () => {
  const sheet = {
    name: 'Sheet 1',
    headers: ['Sample', 'Titre (ng/mL)'],
    rows: [
      { Sample: 'alpha', 'Titre (ng/mL)': '12.5' },
      { Sample: 'beta', 'Titre (ng/mL)': '<LOD' },
      { Sample: 'gamma', 'Titre (ng/mL)': '< 0.5' },
      { Sample: 'delta', 'Titre (ng/mL)': '' },
    ],
  }

  it('keeps a number column a number and puts the sign beside it', () => {
    const split = splitLimitColumns(sheet)

    expect(split.headers).toEqual([
      'Sample',
      'Titre (ng/mL)',
      'Titre (ng/mL) limit',
    ])
    expect(split.rows.map((row) => row['Titre (ng/mL)'])).toEqual([
      '12.5',
      '',
      '0.5',
      '',
    ])
    expect(split.rows.map((row) => row['Titre (ng/mL) limit'])).toEqual([
      '',
      '<LOD',
      '<',
      '',
    ])

    const columns = inferImportColumns(split.headers, split.rows)

    expect(
      columns.map((column) => [column.name, column.type, column.unit]),
    ).toEqual([
      ['Sample', 'text', null],
      ['Titre', 'decimal', 'ng/mL'],
      ['Titre (ng/mL) limit', 'text', null],
    ])
  })

  it('leaves text columns and all-limit columns alone', () => {
    const text = {
      ...sheet,
      rows: [...sheet.rows, { Sample: 'eps', 'Titre (ng/mL)': 'high' }],
    }

    expect(splitLimitColumns(text)).toBe(text)

    const only = {
      ...sheet,
      rows: [{ Sample: 'alpha', 'Titre (ng/mL)': '<LOD' }],
    }

    expect(splitLimitColumns(only)).toBe(only)
  })
})
