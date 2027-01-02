import { describe, expect, it } from 'vitest'

import type { CanonicalSheetGridMatrix } from './canonical-sheet-grid'
import {
  arrangeRows,
  overlayUnsavedCells,
  steadyRowOrder,
} from './sheet-unsaved-overlay'

const column = (id: string): CanonicalSheetGridMatrix['columns'][number] => ({
  id,
  label: id,
  origin: 'local',
  editable: true,
  field: null,
  group: 'Local',
  presentation: { kind: 'text', inputType: 'text' },
})

const sheet = (
  rows: Array<[key: string, value: string]>,
): CanonicalSheetGridMatrix => ({
  columns: [column('name')],
  rowKeys: rows.map(([key]) => key),
  rowKinds: rows.map(() => 'local'),
  data: rows.map(([, value]) => [value]),
})

const unsaved = (rowKey: string, value: string, columnId = 'name') => ({
  rowKey,
  columnId,
  value,
})

describe('overlayUnsavedCells', () => {
  it('draws an unsaved edit over the stored value', () => {
    const drawn = overlayUnsavedCells(sheet([['k1', 'old']]), [
      unsaved('k1', 'new'),
    ])

    expect(drawn.data).toEqual([['new']])
  })

  it('adds unsaved new rows at the end in the order they were made', () => {
    const drawn = overlayUnsavedCells(sheet([['k9', 'a']]), [
      unsaved('k3', 'c'),
      unsaved('k2', 'b'),
    ])

    expect(drawn.rowKeys).toEqual(['k9', 'k2', 'k3'])
    expect(drawn.data.flat()).toEqual(['a', 'b', 'c'])
  })

  it('returns the stored sheet itself once it holds every value', () => {
    const stored = sheet([['k1', 'a']])

    expect(overlayUnsavedCells(stored, [unsaved('k1', 'a')])).toBe(stored)
    expect(overlayUnsavedCells(stored, [unsaved('k2', 'b', 'gone')])).toBe(
      stored,
    )
  })
})

describe('steadyRowOrder', () => {
  it('opens a sheet in the order it is stored in', () => {
    expect(steadyRowOrder([], ['k1', 'k2'])).toEqual(['k1', 'k2'])
  })

  it('leaves a new row where it was typed when its key sorts first', () => {
    expect(steadyRowOrder(['k8', 'k9', 'k1'], ['k1', 'k8', 'k9'])).toEqual([
      'k8',
      'k9',
      'k1',
    ])
  })

  it('drops deleted rows and puts other new rows last', () => {
    expect(steadyRowOrder(['k8', 'k9'], ['k1', 'k9'])).toEqual(['k9', 'k1'])
  })

  it('keeps the order of rows that come from a dataset, ahead of typed rows', () => {
    expect(
      steadyRowOrder(
        ['sb-row-v1:a', 'k1'],
        ['sb-row-v1:b', 'sb-row-v1:a', 'k1'],
      ),
    ).toEqual(['sb-row-v1:b', 'sb-row-v1:a', 'k1'])
  })

  it('returns the same list when nothing moved', () => {
    const drawn = ['k2', 'k1']

    expect(steadyRowOrder(drawn, ['k1', 'k2'])).toBe(drawn)
  })
})

describe('arrangeRows', () => {
  it('moves each row with its values', () => {
    const arranged = arrangeRows(
      sheet([
        ['k1', 'a'],
        ['k2', 'b'],
      ]),
      ['k2', 'k1'],
    )

    expect(arranged.rowKeys).toEqual(['k2', 'k1'])
    expect(arranged.data).toEqual([['b'], ['a']])
  })
})
