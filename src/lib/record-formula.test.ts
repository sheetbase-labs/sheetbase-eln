import type { z } from 'zod'
import { describe, expect, it } from 'vitest'

import {
  checkRecordFormula,
  evaluateRecordFormulas,
  recordFormulaReferences,
} from './record-formula'
import type {
  RecordFormulaField,
  RecordFormulaSnapshot,
} from './record-formula'

const MASS = '11111111-1111-4111-8111-111111111111'
const VOLUME = '22222222-2222-4222-8222-222222222222'
const OUT = '33333333-3333-4333-8333-333333333333'

function field(
  id: string,
  name: string,
  logicalType: string,
  extra: Partial<RecordFormulaField> = {},
): RecordFormulaField {
  return {
    id,
    name,
    label: name,
    logicalType,
    nullable: true,
    quantity: null,
    unit: null,
    validation: {},
    cardinality: 'one',
    ...extra,
  }
}

const count = field(MASS, 'cells', 'decimal')
const wells = field(VOLUME, 'wells', 'decimal')

const mass = field(MASS, 'mass_g', 'decimal', {
  quantity: { kind: 'mass', dimension: 'mass', storageUnit: 'g' },
})

const volume = field(VOLUME, 'volume_ml', 'decimal', {
  quantity: { kind: 'volume', dimension: 'volume', storageUnit: 'mL' },
})

function snapshot(
  out: RecordFormulaField,
  customFields: Record<string, z.core.util.JSONType>,
  inputs = [mass, volume],
): RecordFormulaSnapshot {
  return {
    recordId: 'r',
    locked: false,
    held: false,
    inputsHash: 'h',
    customFields,
    fields: [...inputs, out],
  }
}

describe('record formulas', () => {
  it('lists the fields a formula reads once each, ignoring quoted text', () => {
    expect(
      recordFormulaReferences('=IF([a]>1,"[not_a_field]",[b])+[a]'),
    ).toEqual(['a', 'b'])
  })

  it('works out a value, with the unit the inputs imply', () => {
    const plain = field(OUT, 'twice', 'decimal', {
      validation: { formula: '=[mass_g]*2' },
    })

    const outcome = evaluateRecordFormulas(snapshot(plain, { mass_g: 2.5 }))
    expect(outcome.values).toEqual({ twice: 5 })
    expect(outcome.results.twice).toEqual({ status: 'value' })

    const checked = checkRecordFormula({
      formula: '=[mass_g]*2',
      fieldName: 'twice',
      resultType: 'decimal',
      fields: [mass, volume],
    })

    expect(checked).toEqual({
      ok: true,
      quantity: { kind: 'mass', dimension: 'mass', storageUnit: 'g' },
    })
  })

  it('stays empty and says what it waits for when an input is blank', () => {
    const ratio = field(OUT, 'density', 'decimal', {
      validation: { formula: '=[cells]/[wells]' },
    })

    const outcome = evaluateRecordFormulas(
      snapshot(ratio, { cells: 4, wells: null }, [count, wells]),
    )

    expect(outcome.values.density).toBeNull()
    expect(outcome.results.density).toEqual({
      status: 'blank',
      message: 'Waiting for wells.',
    })
  })

  it('gives a plain error for a divide by zero', () => {
    const ratio = field(OUT, 'density', 'decimal', {
      validation: { formula: '=[cells]/[wells]' },
    })

    const outcome = evaluateRecordFormulas(
      snapshot(ratio, { cells: 4, wells: 0 }, [count, wells]),
    )

    expect(outcome.values.density).toBeNull()
    expect(outcome.results.density).toEqual({
      status: 'error',
      message: 'The formula divides by zero.',
    })
  })

  it('refuses a result at a detection limit instead of calculating on it', () => {
    const text = field(VOLUME, 'reading', 'text')

    const out = field(OUT, 'twice', 'decimal', {
      validation: { formula: '=[reading]*2' },
    })

    const outcome = evaluateRecordFormulas(
      snapshot(out, { reading: '<0.5' }, [text]),
    )

    expect(outcome.results.twice.status).toBe('error')
  })

  it('rejects an integer field whose answer has decimals', () => {
    const whole = field(OUT, 'whole', 'integer', {
      validation: { formula: '=[mass_g]/2' },
    })

    const outcome = evaluateRecordFormulas(snapshot(whole, { mass_g: 3 }))
    expect(outcome.values.whole).toBeNull()
    expect(outcome.results.whole.status).toBe('error')
  })

  it('refuses unit mixes, unknown fields and calculated inputs on save', () => {
    const base = {
      fieldName: 'x',
      resultType: 'decimal',
      fields: [mass, volume],
    }

    expect(
      checkRecordFormula({ ...base, formula: '=[mass_g]+[volume_ml]' }).ok,
    ).toBe(false)

    expect(checkRecordFormula({ ...base, formula: '=[nope]*2' })).toEqual({
      ok: false,
      message: 'There is no field called [nope].',
    })

    const calculated = field(OUT, 'twice', 'decimal', {
      validation: { formula: '=[mass_g]*2' },
    })

    expect(
      checkRecordFormula({
        ...base,
        formula: '=[twice]+1',
        fields: [mass, calculated],
      }).ok,
    ).toBe(false)
    expect(checkRecordFormula({ ...base, formula: '=2*3' }).ok).toBe(false)
  })

  it('gives text answers', () => {
    const label = field(OUT, 'label', 'text', {
      validation: { formula: '=IF([mass_g]>1,"heavy","light")' },
    })

    expect(
      evaluateRecordFormulas(snapshot(label, { mass_g: 2 })).values.label,
    ).toBe('heavy')
  })
})
