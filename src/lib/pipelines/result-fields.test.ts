import { describe, expect, it } from 'vitest'

import { resultFields } from './result-fields'

describe('resultFields', () => {
  it('keeps the types of a dataset’s own columns and reads the rest from the rows', () => {
    const result = {
      columns: ['vessel', 'day', 'ratio', 'plate_count'],
      rows: [
        ['1', 3, '0.21', 4],
        ['2', 4, null, 5],
      ],
      rowCount: 2,
      truncated: false,
    }

    expect(
      resultFields(result, [
        { key: 'vessel', label: 'Vessel ID', type: 'text' },
        { key: 'day', label: 'Day', type: 'integer' },
      ]),
    ).toEqual([
      { key: 'vessel', label: 'Vessel ID', type: 'text' },
      { key: 'day', label: 'Day', type: 'integer' },
      { key: 'ratio', label: 'Ratio', type: 'decimal' },
      { key: 'plate_count', label: 'Plate count', type: 'decimal' },
    ])
  })
})
