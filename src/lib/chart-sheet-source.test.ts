import { describe, expect, it } from 'vitest'

import { sheetChartColumns, sheetChartRows } from './chart-sheet-source'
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
