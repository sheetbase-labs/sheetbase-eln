import { describe, expect, it } from 'vitest'

import { calculationQuantityEdits } from './sheet-calculation-quantities'
import { parseSheetInstanceState } from './sheet-instance'

const INPUT = 'b2000000-0000-4000-8000-000000000001'
const CALC = 'b3000000-0000-4000-8000-000000000001'

const unit = (symbol: string | null) =>
  symbol ? { kind: 'quantity', dimension: symbol, storageUnit: symbol } : null

const field = (id: string, computed: boolean, symbol: string | null) => ({
  fieldId: id,
  key: computed ? 'doubled' : 'titre',
  label: computed ? 'Doubled' : 'Titre',
  description: null,
  logicalType: 'decimal' as const,
  nullable: true,
  defaultValue: null,
  cardinality: 'one' as const,
  quantity: unit(symbol),
  validation: {},
  category: null,
  relationship: null,
  computation: computed
    ? { mode: 'computed' as const, expressionId: id }
    : { mode: 'stored' as const },
  lifecycle: 'active' as const,
})

const state = (inputUnit: string | null, outputUnit: string | null) =>
  parseSheetInstanceState({
    bindings: [],
    localFields: [field(INPUT, false, inputUnit)],
    localValues: {},
    instanceCalculations: [
      {
        id: CALC,
        key: 'doubled',
        label: 'Doubled',
        lifecycle: 'active',
        outputField: field(CALC, true, outputUnit),
        dependencies: [{ kind: 'local-field', id: INPUT }],
        expression: { language: 'sheetbase-formula-v1', source: '=(A1*2)' },
      },
    ],
    calculationOverrides: {},
    presentation: {
      columnOrder: [],
      hiddenColumnIds: [],
      columnWidths: {},
      frozenColumnCount: 0,
      density: 'standard',
    },
    provenance: { createdFrom: 'ad_hoc' },
  })

describe('calculated columns follow the unit of the column they read', () => {
  it('moves the answer to the new unit when the column is relabelled', () => {
    const edits = calculationQuantityEdits(state('IU/mL', 'mg/mL'))

    expect(edits).toHaveLength(1)
    expect(edits[0].outputField.quantity).toMatchObject({
      storageUnit: 'IU/mL',
    })
  })

  it('gives the answer a unit when the column gets its first one', () => {
    expect(
      calculationQuantityEdits(state('mg/mL', null))[0].outputField.quantity,
    ).toMatchObject({ storageUnit: 'mg/mL' })
  })

  it('drops the unit from the answer when the column loses its unit', () => {
    expect(
      calculationQuantityEdits(state(null, 'mg/mL'))[0].outputField.quantity,
    ).toBeNull()
  })

  it('changes nothing when they already agree', () => {
    expect(calculationQuantityEdits(state('mg/mL', 'mg/mL'))).toEqual([])
  })
})
