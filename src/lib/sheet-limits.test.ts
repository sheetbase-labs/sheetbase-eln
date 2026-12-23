import { describe, expect, it } from 'vitest'

import { applyLimitColumns } from './chart-data'
import type { ResolvedDataset } from './chart-data'
import {
  numericTextFieldIds,
  sheetChartData,
  sheetChartRows,
} from './chart-sheet-source'
import { sheetInstanceFromWire } from './sheet-instance-data'
import { validSheetInstanceState } from './sheet-instance.test'
import { sheetDatasetFields, sheetDatasetRows } from './sheet-to-dataset'

function sheetWith(cells: string[]) {
  const base = validSheetInstanceState()
  const field = base.localFields[0]
  const keys = cells.map(() => crypto.randomUUID())

  const state = {
    ...base,
    bindings: [],
    localValues: Object.fromEntries(
      cells.map((cell, index) => [keys[index], { [field.fieldId]: cell }]),
    ),
  }

  return {
    fieldId: field.fieldId,
    instance: sheetInstanceFromWire({
      id: crypto.randomUUID(),
      workspace_id: crypto.randomUUID(),
      project_id: null,
      notebook_record_id: null,
      source_definition_version_id: null,
      name: 'Titres',
      description: null,
      lifecycle: 'active',
      revision: '1',
      state,
      duplicated_from_instance_id: null,
      created_at: '2026-08-14T10:00:00Z',
      updated_at: '2026-08-14T10:00:00Z',
      created_by_user_id: 'user',
      updated_by_user_id: 'user',
    }),
  }
}

describe('a sheet column with results at a limit', () => {
  const cells = ['12.5', '<LOD', '<0.5', '3']

  it('stays a number column and plots limits at half the limit', () => {
    const { instance, fieldId } = sheetWith(cells)

    expect(numericTextFieldIds(instance).has(fieldId)).toBe(true)
    expect(sheetChartRows(instance).map((row) => row[fieldId])).toEqual([
      12.5,
      null,
      0.25,
      3,
    ])
  })

  it('says how many were counted and how', () => {
    const { instance, fieldId } = sheetWith(cells)

    expect(sheetChartData(instance).limits).toEqual([
      expect.objectContaining({
        fieldId,
        censored: 2,
        total: 4,
        mostly: false,
      }),
    ])
  })

  it('is not a number column when it holds only limits', () => {
    const { instance, fieldId } = sheetWith(['<LOD', '<0.5'])

    expect(numericTextFieldIds(instance).has(fieldId)).toBe(false)
  })

  it('becomes a number column and a sign column in a dataset', () => {
    const { instance, fieldId } = sheetWith(cells)
    const fields = sheetDatasetFields(instance)

    expect(fields.map((field) => [field.label, field.logicalType])).toEqual([
      ['Observation', 'decimal'],
      ['Observation limit', 'text'],
    ])

    const signId = fields[1].fieldId
    const rows = sheetDatasetRows(instance, fields).map((row) => row.values)

    expect(rows).toEqual([
      { [fieldId]: 12.5 },
      { [signId]: '<LOD' },
      { [fieldId]: 0.5, [signId]: '<' },
      { [fieldId]: 3 },
    ])
  })
})

describe('a dataset with a limit column beside a number column', () => {
  const dataset: ResolvedDataset = {
    source: {
      datasetId: 'd',
      name: 'Titres',
      workspaceId: 'w',
      schemaVersionId: 's',
      schemaVersionNumber: 1,
      revision: 1,
      columns: [
        { id: 'a', label: 'Titre', logicalType: 'decimal' },
        { id: 'b', label: 'Titre limit', logicalType: 'text' },
      ],
    },
    rows: [{ a: 12.5 }, { b: '<LOD' }, { a: 0.5, b: '<' }, { a: 90, b: '>' }],
    truncated: false,
    totalCount: 4,
  }

  it('counts limits under the policy and says so', () => {
    const result = applyLimitColumns(dataset)

    expect(result.rows.map((row) => row.a)).toEqual([12.5, null, 0.25, 90])
    expect(result.limits).toEqual([
      expect.objectContaining({ fieldId: 'a', censored: 3 }),
    ])
  })

  it('leaves a dataset without limit columns alone', () => {
    const plain = {
      ...dataset,
      source: { ...dataset.source, columns: [dataset.source.columns[0]] },
    }

    expect(applyLimitColumns(plain)).toBe(plain)
  })
})

describe('rows read by key, as the assistant analysis does', () => {
  it('counts limits the same way and says so', async () => {
    const { applyLimitsToKeyedRows } = await import('./censored-value')

    const result = applyLimitsToKeyedRows(
      [
        { key: 'titre', label: 'Titre', type: 'decimal' },
        { key: 'titre_limit', label: 'Titre limit', type: 'text' },
      ],
      [
        { titre: 12.5 },
        { titre_limit: '<LOD' },
        { titre: 0.5, titre_limit: '<' },
      ],
    )

    expect(result.rows.map((row) => row['titre'])).toEqual([12.5, null, 0.25])
    expect(result.notes).toEqual([
      expect.objectContaining({ column: 'Titre', censored: 2 }),
    ])
  })
})

describe('how many results a column holds', () => {
  it('counts a limit given by its label alone as a result', () => {
    const dataset: ResolvedDataset = {
      source: {
        datasetId: 'd',
        name: 'Titres',
        workspaceId: 'w',
        schemaVersionId: 's',
        schemaVersionNumber: 1,
        revision: 1,
        columns: [
          { id: 'a', label: 'Titre', logicalType: 'decimal' },
          { id: 'b', label: 'Titre limit', logicalType: 'text' },
        ],
      },
      rows: [{ a: 12.5 }, { b: '<LOD' }, { a: 0.5, b: '<' }, { a: 3 }],
      truncated: false,
      totalCount: 4,
    }

    expect(applyLimitColumns(dataset).limits).toEqual([
      expect.objectContaining({ censored: 2, total: 4, mostly: false }),
    ])
  })
})
