import { describe, expect, it } from 'vitest'

import { labelWithoutUnit, unitHintFor, unitInLabel } from '#/lib/data-check'

describe('unitInLabel', () => {
  it.each([
    ['IC50 (nM)', 'nM'],
    ['Purity [%]', '%'],
    ['Titre (vg/mL)', 'vg/mL'],
    ['Temp (°C)', '°C'],
    ['Passage', null],
    ['Target (primary lead)', null],
    ['Count (12)', null],
  ])('%s -> %s', (label, unit) => {
    expect(unitInLabel(label)).toBe(unit)
  })
})

describe('labelWithoutUnit', () => {
  it('drops only a real unit', () => {
    expect(labelWithoutUnit('IC50 (nM)')).toBe('IC50')
    expect(labelWithoutUnit('Target (primary lead)')).toBe(
      'Target (primary lead)',
    )
  })
})

describe('unitHintFor', () => {
  it('offers a unit for numbers without one', () => {
    expect(unitHintFor('IC50 (nM)', 'decimal', null)).toBe('nM')
    expect(unitHintFor('IC50 (nM)', 'decimal', 'nM')).toBeNull()
    expect(unitHintFor('IC50 (nM)', 'text', null)).toBeNull()
  })
})
