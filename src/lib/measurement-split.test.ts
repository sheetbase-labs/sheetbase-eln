import { describe, expect, it } from 'vitest'

import { CHART_SPEC_VERSION } from '#/lib/chart-spec'
import type { ChartSpec } from '#/lib/chart-spec'
import {
  measurementSplit,
  openingMeasurement,
  showMeasurement,
  shownMeasurement,
} from './measurement-split'

const columns = [
  { id: 'sample', label: 'Sample', logicalType: 'text' },
  { id: 'what', label: 'Measurement', logicalType: 'text' },
  { id: 'value', label: 'Value', logicalType: 'number' },
  { id: 'unit', label: 'Unit', logicalType: 'text' },
]

const row = (sample: string, what: string, value: number, unit: string) => ({
  sample,
  what,
  value,
  unit,
})

const mixed = [
  row('S1', 'Viability', 92, '%'),
  row('S2', 'Viability', 90, '%'),
  row('S3', 'Viability', 88, '%'),
  row('S1', 'Capsid titre', 4e12, 'vg/mL'),
  row('S2', 'Capsid titre', 5e12, 'vg/mL'),
  row('S1', 'Turbidity', 12, 'NTU'),
  row('S2', 'Turbidity', 14, 'NTU'),
]

const blank: ChartSpec = {
  specVersion: CHART_SPEC_VERSION,
  type: 'box',
  datasets: [{ datasetId: 'd' }],
  fields: {
    x: null,
    y: { fieldId: 'value' },
    series: null,
    color: null,
    size: null,
    facet: null,
  },
  filters: [],
  transformations: [],
  typeParams: {},
  overlays: { errorBars: null },
  display: {
    axes: { x: { scale: 'linear' }, y: { scale: 'linear' } },
    series: [],
  },
}

describe('measurementSplit', () => {
  it('finds the column that names measurements with different units', () => {
    const split = measurementSplit(columns, mixed, 'value')!

    expect(split.columnLabel).toBe('Measurement')
    expect(split.groups.map((g) => [g.value, g.unit])).toEqual([
      ['Viability', '%'],
      ['Capsid titre', 'vg/mL'],
      ['Turbidity', 'NTU'],
    ])
    expect(openingMeasurement(split)).toBe('Viability')
  })

  it('opens on a measurement whose values differ', () => {
    const flat = mixed.map((r) =>
      r.what === 'Viability' ? { ...r, value: 92.4 } : r,
    )

    expect(openingMeasurement(measurementSplit(columns, flat, 'value')!)).toBe(
      'Capsid titre',
    )
  })

  it('leaves alone groups that can share an axis', () => {
    const rows = mixed.slice(0, 3).flatMap((r) => [
      { ...r, what: 'Fed-batch' },
      { ...r, what: 'Perfusion' },
    ])

    expect(measurementSplit(columns, rows, 'value')).toBeNull()
  })
})

describe('showMeasurement', () => {
  it('filters to one measurement and names the axis, then shows all again', () => {
    const split = measurementSplit(columns, mixed, 'value')!
    const one = showMeasurement(blank, split, 'Turbidity', 'Value')

    expect(one.filters).toEqual([
      { fieldId: 'what', op: 'eq', value: 'Turbidity' },
    ])
    expect(one.display.axes.y).toMatchObject({
      label: 'Turbidity',
      unit: 'NTU',
    })
    expect(shownMeasurement(one, split)?.value).toBe('Turbidity')

    const all = showMeasurement(one, split, null, 'Value')

    expect(all.filters).toEqual([])
    expect(all.display.axes.y.label).toBe('Value')
    expect(shownMeasurement(all, split)).toBeNull()
  })
})
