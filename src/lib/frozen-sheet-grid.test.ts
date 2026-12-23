import { describe, expect, it } from 'vitest'

import {
  formatFrozenCell,
  frozenSheetGridFromEvidence,
  frozenSheetGridFromState,
} from './frozen-sheet-grid'

const fieldId = '10000000-0000-4000-8000-000000000004'
const hiddenId = '10000000-0000-4000-8000-000000000006'
const rowId = '10000000-0000-4000-8000-000000000005'

describe('frozenSheetGridFromState', () => {
  it('builds labelled columns and cell values without exposing field UUIDs as headers', () => {
    const grid = frozenSheetGridFromState({
      localFields: [
        {
          fieldId,
          key: 'observation',
          label: 'Observation',
        },
        {
          fieldId: hiddenId,
          key: 'hidden',
          label: 'Hidden',
        },
      ],
      localValues: {
        [rowId]: { [fieldId]: 'independent value', [hiddenId]: 'secret' },
      },
      presentation: {
        columnOrder: [fieldId, hiddenId],
        hiddenColumnIds: [hiddenId],
      },
    })

    expect(grid.columns).toEqual([{ id: fieldId, label: 'Observation' }])
    expect(grid.rows).toEqual([['independent value']])
    expect(grid.columns[0]?.label).not.toContain('10000000')
  })

  it('returns an empty grid when the snapshot has no local fields', () => {
    expect(frozenSheetGridFromState({})).toEqual({
      columns: [],
      rows: [],
      rowKeys: null,
    })
  })

  it('prefers a stored composed grid over live-local reconstruction', () => {
    const grid = frozenSheetGridFromEvidence({
      instanceState: {
        localFields: [{ fieldId, key: 'observation', label: 'Observation' }],
        localValues: { [rowId]: { [fieldId]: 'later local' } },
      },
      composedGrid: {
        columns: [{ id: fieldId, label: 'Sample' }],
        rows: [['frozen-sample']],
      },
    })

    expect(grid).toEqual({
      columns: [{ id: fieldId, label: 'Sample' }],
      rows: [['frozen-sample']],
      rowKeys: null,
    })
  })

  it('preserves stored asymmetric row order and never borrows identities from local state', () => {
    const secondRow = '10000000-0000-4000-8000-000000000008'

    const evidence = {
      instanceState: { localValues: { [rowId]: {}, [secondRow]: {} } },
      composedGrid: {
        columns: [{ id: fieldId, label: 'Sample' }],
        rowKeys: [secondRow, rowId],
        rows: [['94'], ['13']],
      },
    }

    expect(frozenSheetGridFromEvidence(evidence)).toMatchObject({
      rowKeys: [secondRow, rowId],
      rows: [['94'], ['13']],
    })

    for (const rowKeys of [undefined, [rowId], [rowId, rowId], ['0', '1']]) {
      expect(
        frozenSheetGridFromEvidence({
          ...evidence,
          composedGrid: { ...evidence.composedGrid, rowKeys },
        }).rowKeys,
      ).toBeNull()
    }
  })
})

describe('formatFrozenCell', () => {
  it('writes a very large number the way the live sheet shows it', () => {
    expect(formatFrozenCell(730000000000)).toBe('7.3 × 10¹¹')
    expect(formatFrozenCell(84.9)).toBe('84.9')
    expect(formatFrozenCell(150)).toBe('150')
  })
})

describe('the unit of a column in a frozen sheet', () => {
  const unitField = {
    fieldId: 'f1',
    label: 'Titre',
    quantity: { kind: 'quantity', dimension: 'IU/mL', storageUnit: 'IU/mL' },
  }

  it('is in the column name for a sheet frozen with only its own columns', () => {
    const grid = frozenSheetGridFromEvidence({
      instanceState: {
        localFields: [unitField, { fieldId: 'f2', label: 'Group' }],
        localValues: { r1: { f1: '1.0', f2: 'a' } },
        presentation: {},
      },
    })

    expect(grid.columns.map((column) => column.label)).toEqual([
      'Titre (IU/mL)',
      'Group',
    ])
    expect(grid.rows).toEqual([['1.0', 'a']])
  })

  it('is in the column name for a composed grid, calculated columns included', () => {
    const grid = frozenSheetGridFromEvidence({
      instanceState: { localFields: [unitField] },
      composedGrid: {
        columns: [
          { id: 'f1', label: 'Titre' },
          { id: 'c1', label: 'Doubled' },
        ],
        fields: [unitField, { ...unitField, fieldId: 'c1', label: 'Doubled' }],
        rows: [['1.0', 2]],
      },
    })

    expect(grid.columns.map((column) => column.label)).toEqual([
      'Titre (IU/mL)',
      'Doubled (IU/mL)',
    ])
  })
})
