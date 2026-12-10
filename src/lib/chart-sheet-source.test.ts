import { describe, expect, it } from 'vitest'

import {
  chartSpecForColumns,
  numericTextFieldIds,
  sheetChartColumns,
  sheetChartRows,
} from './chart-sheet-source'
import { sheetInstanceFromWire } from './sheet-instance-data'
import { validSheetInstanceState } from './sheet-instance.test'
import { sheetDatasetFields, sheetDatasetRows } from './sheet-to-dataset'

function sheet() {
  const state = validSheetInstanceState()

  const fieldId = state.localFields[0].fieldId

  const rows = Object.keys(state.localValues)

  return {
    fieldId,
    rows,
    instance: sheetInstanceFromWire({
      id: crypto.randomUUID(),
      workspace_id: crypto.randomUUID(),
      project_id: null,
      notebook_record_id: null,
      source_definition_version_id: null,
      name: 'Run 1',
      description: null,
      lifecycle: 'active',
      revision: '3',
      state: { ...state, bindings: [] },
      duplicated_from_instance_id: null,
      created_at: '2026-08-14T10:00:00Z',
      updated_at: '2026-08-14T10:00:00Z',
      created_by_user_id: 'user',
      updated_by_user_id: 'user',
    }),
  }
}

describe('charting a notebook sheet', () => {
  it('offers the sheet columns and one row per sheet row', () => {
    const { instance, fieldId, rows } = sheet()

    expect(sheetChartColumns(instance)).toEqual([
      expect.objectContaining({ id: fieldId, label: 'Observation' }),
    ])

    expect(sheetChartRows(instance)).toEqual([
      expect.objectContaining({ [fieldId]: 'independent value' }),
    ])

    expect(sheetChartRows(instance)).toHaveLength(rows.length)
  })

  it('turns the sheet into dataset fields and rows keeping ids', () => {
    const { instance, fieldId, rows } = sheet()
    const fields = sheetDatasetFields(instance)

    expect(fields).toEqual([
      expect.objectContaining({
        fieldId,
        key: 'observation',
        logicalType: 'text',
      }),
    ])

    expect(sheetDatasetRows(instance, fields)).toEqual([
      {
        operation: 'create',
        rowId: rows[0],
        values: { [fieldId]: 'independent value' },
      },
    ])
  })
})

describe('the default chart of a sheet', () => {
  const label = { id: 'a', label: 'Aliquot', logicalType: 'text' } as const
  const titre = { id: 'b', label: 'Titre', logicalType: 'decimal' } as const
  const p24 = { id: 'c', label: 'p24', logicalType: 'decimal' } as const

  it('plots the first two number columns against each other', () => {
    const spec = chartSpecForColumns('d', 'line', [label, titre, p24])

    expect(spec.fields.x).toEqual({ fieldId: 'b' })
    expect(spec.fields.y).toEqual({ fieldId: 'c' })
  })

  it('labels the dots by the first text column when only one is a number', () => {
    const spec = chartSpecForColumns('d', 'strip', [label, titre])

    expect(spec.fields.x).toEqual({ fieldId: 'a' })
    expect(spec.fields.y).toEqual({ fieldId: 'b' })
  })
})

describe('number columns with gaps', () => {
  it('still reads a text column as numbers when some cells are empty or a dash', () => {
    const { instance, fieldId, rows } = sheet()

    const gappy = {
      ...instance,
      state: {
        ...instance.state,
        localValues: {
          [rows[0]]: { [fieldId]: '4.37' },
          second: { [fieldId]: '' },
          third: { [fieldId]: null },
          fourth: { [fieldId]: '—' },
        },
      },
    }

    expect(numericTextFieldIds(gappy).has(fieldId)).toBe(true)
  })

  it('reads a text column whose typed numbers were saved as numbers', () => {
    const { instance, fieldId, rows } = sheet()

    const typed = {
      ...instance,
      state: {
        ...instance.state,
        localValues: {
          [rows[0]]: { [fieldId]: 41 },
          second: { [fieldId]: 39 },
        },
      },
    }

    expect(numericTextFieldIds(typed).has(fieldId)).toBe(true)
  })
})
