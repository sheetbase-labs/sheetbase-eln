import { describe, expect, it } from 'vitest'

import { typedFormulaSource } from './sheet-typed-formula'
import {
  buildSheetCalculationExpression,
  inferCalculationQuantity,
} from './sheet-calculation'

const A = '6304ebfe-aed7-4f43-b343-384c4c0ef88e'
const B = '7304ebfe-aed7-4f43-b343-384c4c0ef88e'
const columnIds = [A, B]

describe('typedFormulaSource', () => {
  it('turns a formula typed in row 7 into a calculation over the first row', () => {
    expect(
      typedFormulaSource({ text: '=B7*2', rowNumber: 7, columnIds }),
    ).toEqual({ ok: true, source: '=B1*2' })
  })

  it('reads the grid\u2019s own column-id form back as column letters', () => {
    expect(
      typedFormulaSource({ text: `=[${B}]3+[${A}]3`, rowNumber: 3, columnIds }),
    ).toEqual({ ok: true, source: '=B1+A1' })
  })

  it('refuses another row, an unknown column and nothing to calculate', () => {
    expect(
      typedFormulaSource({ text: '=B6*2', rowNumber: 7, columnIds }),
    ).toEqual({ ok: false, reason: 'other_row' })
    expect(
      typedFormulaSource({ text: '=F7*2', rowNumber: 7, columnIds }),
    ).toEqual({ ok: false, reason: 'unknown_column' })
    expect(typedFormulaSource({ text: '=', rowNumber: 7, columnIds })).toEqual({
      ok: false,
      reason: 'empty',
    })
  })

  it('leaves text in quotes alone and builds a valid calculation', () => {
    const typed = typedFormulaSource({
      text: '=IF(B2>1,"A2","no")',
      rowNumber: 2,
      columnIds,
    })

    expect(typed).toEqual({ ok: true, source: '=IF(B1>1,"A2","no")' })

    if (!typed.ok) return

    expect(() =>
      buildSheetCalculationExpression({
        source: typed.source,
        columns: columnIds.map((id) => ({ id, origin: 'local' as const })),
      }),
    ).not.toThrow()
  })
})

describe('the unit a formula answer carries', () => {
  const quantity = {
    kind: 'quantity',
    dimension: 'IU/mL',
    storageUnit: 'IU/mL',
  }

  const columns = [
    { id: 'c1', origin: 'local' as const, field: { quantity } },
    { id: 'c2', origin: 'local' as const, field: { quantity } },
    { id: 'c3', origin: 'local' as const, field: { quantity: null } },
  ]

  it('keeps the unit when a column is scaled', () => {
    expect(inferCalculationQuantity({ source: '=A1*2', columns })).toEqual(
      quantity,
    )
  })

  it('has no unit for a ratio of two columns in the same unit', () => {
    expect(inferCalculationQuantity({ source: '=A1/B1', columns })).toBeNull()
  })

  it('has no unit when the columns have none', () => {
    expect(inferCalculationQuantity({ source: '=C1*2', columns })).toBeNull()
  })
})
