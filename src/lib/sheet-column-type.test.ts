import { describe, expect, it } from 'vitest'

import {
  columnTypeChoices,
  planColumnChange,
  SETTABLE_COLUMN_TYPES,
} from './sheet-column-type'
import type { SheetLocalField } from './sheet-column-type'

const text: SheetLocalField = {
  fieldId: '11111111-1111-4111-8111-111111111111',
  key: 'titre',
  label: 'Titre',
  description: null,
  logicalType: 'text',
  nullable: true,
  defaultValue: null,
  cardinality: 'one',
  quantity: null,
  validation: {},
  category: null,
  relationship: null,
  computation: { mode: 'stored' },
  lifecycle: 'active',
}

describe('sheet column type and unit', () => {
  it('lets a column of text become any type, and a typed column keep its own', () => {
    expect(columnTypeChoices(text)).toEqual(SETTABLE_COLUMN_TYPES)
    expect(columnTypeChoices({ logicalType: 'decimal' })).toEqual(['decimal'])
    expect(columnTypeChoices({ logicalType: 'reference' })).toEqual([])
  })

  it('makes a number column with a unit when every value is a number', () => {
    const plan = planColumnChange({
      field: text,
      type: 'decimal',
      unit: ' mg/mL ',
      values: ['1.0', '5', '2.50', null, ''],
    })

    expect(plan).toMatchObject({
      ok: true,
      field: {
        logicalType: 'decimal',
        quantity: { storageUnit: 'mg/mL', dimension: 'mg/mL' },
      },
    })
  })

  it('makes an empty column yes or no, and not one whose text the sheet would refuse', () => {
    const change = { field: text, type: 'boolean' as const, unit: '' }

    expect(planColumnChange({ ...change, values: [null, ''] })).toMatchObject({
      ok: true,
      field: { logicalType: 'boolean', quantity: null },
    })
    expect(planColumnChange({ ...change, values: ['Yes'] })).toMatchObject({
      ok: false,
      examples: ['Yes'],
    })
    expect(columnTypeChoices({ logicalType: 'boolean' })).toEqual(['boolean'])
  })

  it('names the values that are not numbers instead of changing the column', () => {
    expect(
      planColumnChange({
        field: text,
        type: 'decimal',
        unit: '',
        values: ['1.0', 'n/a', '5 mg', 'high', 'x'],
      }),
    ).toEqual({
      ok: false,
      reason: 'values',
      count: 4,
      examples: ['n/a', '5 mg', 'high'],
    })
  })

  it('drops the unit when the column is not a number', () => {
    const plan = planColumnChange({
      field: text,
      type: 'text',
      unit: 'mg',
      values: ['a'],
    })

    expect(plan).toMatchObject({ ok: true, field: { quantity: null } })
  })
})

describe('a column that holds results at a limit', () => {
  it('can become a number column, and its limits stay as typed', () => {
    const plan = planColumnChange({
      field: text,
      type: 'decimal',
      unit: 'ng/mL',
      values: ['12.5', '<LOD', '<0.50', '3'],
    })

    expect(plan.ok).toBe(true)
  })

  it('still refuses words that are not limits', () => {
    const plan = planColumnChange({
      field: text,
      type: 'decimal',
      unit: '',
      values: ['12.5', 'high'],
    })

    expect(plan.ok).toBe(false)
  })
})
