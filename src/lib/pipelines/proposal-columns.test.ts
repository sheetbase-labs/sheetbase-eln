import { describe, expect, it } from 'vitest'

import { columnsToShow, proposedColumns } from './proposal-columns'

const rows = [
  { a260: null, capsid_titre: 5.2, well: 'A1', _sb_row_id: 'r1' },
  { a260: null, capsid_titre: null, well: 'A2', _sb_row_id: 'r2' },
]

describe('the columns of a proposal', () => {
  it('leaves out which input row each one is', () => {
    expect(proposedColumns(rows)).toEqual(['a260', 'capsid_titre', 'well'])
    expect(proposedColumns([])).toEqual([])
  })

  it('keeps the order the step gave them, with the blank ones last', () => {
    expect(columnsToShow(rows, ['well', 'a260', 'capsid_titre'])).toEqual([
      'well',
      'capsid_titre',
      'a260',
    ])
  })

  it('shows every column of a proposal stored without an order', () => {
    expect(columnsToShow(rows, [])).toEqual(['capsid_titre', 'well', 'a260'])
  })
})
