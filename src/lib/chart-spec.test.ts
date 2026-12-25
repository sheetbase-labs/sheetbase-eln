import { describe, expect, it } from 'vitest'

import {
  CHART_PALETTE,
  CHART_SPEC_VERSION,
  applyFilters,
  formatScientific,
  chartSpecReferencedFieldIds,
  chartStringParameter,
  chartShelfUnitLabel,
  chartUnitSymbol,
  materialiseChart,
  materialiseFacetedCharts,
  validateChartPayload,
  validateChartSpec,
} from './chart-spec'
import type { ChartColumn, ChartSpec } from './chart-spec'

const DATASET_ID = '0198d970-e266-4000-8000-000000000001'
const COL_DAYS = '0198d970-e266-4000-8000-000000000002'
const COL_GCN = '0198d970-e266-4000-8000-000000000003'
const COL_REP = '0198d970-e266-4000-8000-000000000004'
const COL_ERR = '0198d970-e266-4000-8000-000000000005'

describe('authoring display metadata', () => {
  it('retains arbitrary parameter strings and uses the caller fallback only for nonstrings', () => {
    expect(chartStringParameter('future-aggregate', 'mean')).toBe(
      'future-aggregate',
    )
    expect(chartStringParameter('', 'zscore')).toBe('')
    expect(chartStringParameter('  future method  ', 'zscore')).toBe(
      '  future method  ',
    )

    for (const value of [undefined, null, 7, false, {}, ['mean']]) {
      expect(chartStringParameter(value)).toBe('')
      expect(chartStringParameter(value, 'mean')).toBe('mean')
      expect(chartStringParameter(value, 'zscore')).toBe('zscore')
    }
  })

  it('keeps shelf symbols distinct from storage units and preserves their whitespace', () => {
    const metadata = { storageUnit: 'g/L', symbol: ' mg/mL ' }
    expect(chartShelfUnitLabel(metadata)).toBe(' mg/mL ')
    expect(chartUnitSymbol(metadata)).toBe('g/L')
    expect(chartShelfUnitLabel(' mg/L ')).toBe(' mg/L ')
    expect(chartUnitSymbol(' mg/L ')).toBeUndefined()
    expect(chartShelfUnitLabel({ symbol: ' ' })).toBe(' ')
    expect(
      chartShelfUnitLabel(Object.assign([], { symbol: 'array-symbol' })),
    ).toBe('array-symbol')
    expect(
      chartShelfUnitLabel(
        Object.assign(new Date(), { symbol: 'native-symbol' }),
      ),
    ).toBe('native-symbol')

    for (const invalidMetadata of [
      '',
      '  ',
      undefined,
      null,
      4,
      { symbol: '' },
      { symbol: 4 },
      { storageUnit: 'g/L' },
    ]) {
      expect(chartShelfUnitLabel(invalidMetadata)).toBeNull()
    }
  })
})

function baseSpec(overrides: Partial<ChartSpec> = {}): ChartSpec {
  return {
    specVersion: CHART_SPEC_VERSION,
    type: 'line',
    datasets: [{ datasetId: DATASET_ID }],
    fields: {
      x: { fieldId: COL_DAYS },
      y: { fieldId: COL_GCN },
      series: null,
      color: null,
      size: null,
      facet: null,
    },
    filters: [],
    transformations: [],
    typeParams: {},
    display: {
      axes: {
        x: { label: 'Time (days)', scale: 'linear', unit: 'd' },
        y: { label: 'GCN per mL', scale: 'log', unit: 'copies/mL' },
      },
      series: [],
      legend: { visible: true },
      annotations: [],
    },
    overlays: { errorBars: null },
    ...overrides,
  }
}

const COLUMNS: ChartColumn[] = [
  {
    id: COL_DAYS,
    label: 'Time (days)',
    logicalType: 'integer',
    unit: { symbol: 'd' },
  },
  {
    id: COL_GCN,
    label: 'GCN per mL',
    logicalType: 'decimal',
    unit: { symbol: 'copies/mL' },
  },
  {
    id: COL_REP,
    label: 'Replicate',
    logicalType: 'text',
  },
  { id: COL_ERR, label: 'SD', logicalType: 'decimal' },
]

const ROWS = [
  { [COL_DAYS]: 0, [COL_GCN]: 2.31e8, [COL_REP]: 'Rep 1', [COL_ERR]: 1.2e7 },
  { [COL_DAYS]: 7, [COL_GCN]: 1.8e8, [COL_REP]: 'Rep 1', [COL_ERR]: 9.0e6 },
  { [COL_DAYS]: 0, [COL_GCN]: 2.25e8, [COL_REP]: 'Rep 2', [COL_ERR]: 1.1e7 },
  { [COL_DAYS]: 7, [COL_GCN]: 1.72e8, [COL_REP]: 'Rep 2', [COL_ERR]: 8.5e6 },
]

describe('validateChartSpec', () => {
  it('accepts a sheet as the data source and rejects anything else', () => {
    const id = crypto.randomUUID()

    expect(
      validateChartSpec(
        baseSpec({ datasets: [{ datasetId: id, sourceKind: 'sheet' }] }),
      ),
    ).toEqual([])

    // validateChartSpec takes untrusted input, so an unknown kind is plain data.
    const bad = {
      ...baseSpec(),
      datasets: [{ datasetId: id, sourceKind: 'file' }],
    }

    expect(validateChartSpec(bad).map((e) => e.code)).toContain(
      'invalid_dataset_reference',
    )
  })

  it('accepts a valid line spec', () => {
    expect(validateChartSpec(baseSpec())).toEqual([])
  })

  it('accepts a scatter spec without an x field', () => {
    expect(
      validateChartSpec(
        baseSpec({
          type: 'scatter',
          fields: { ...baseSpec().fields, x: null },
        }),
      ),
    ).toEqual([])
  })

  it('rejects a line chart missing the x field', () => {
    const errors = validateChartSpec(
      baseSpec({ fields: { ...baseSpec().fields, x: null } }),
    )

    expect(errors.some((e) => e.field === 'spec.fields.x')).toBe(true)
  })

  it('rejects an unsupported chart type', () => {
    const errors = validateChartSpec({ ...baseSpec(), type: 'pie' })

    expect(errors.some((e) => e.code === 'unsupported_type')).toBe(true)
  })

  it('rejects an unsupported spec version', () => {
    const errors = validateChartSpec(baseSpec({ specVersion: 99 }))
    expect(errors.some((e) => e.code === 'unsupported_spec_version')).toBe(true)
  })

  it('rejects an empty datasets array', () => {
    const errors = validateChartSpec(baseSpec({ datasets: [] }))
    expect(errors.some((e) => e.field === 'spec.datasets')).toBe(true)
  })

  it('rejects a non-UUID datasetId', () => {
    const errors = validateChartSpec(
      baseSpec({ datasets: [{ datasetId: 'not-a-uuid' }] }),
    )

    expect(errors.some((e) => e.code === 'invalid_dataset_reference')).toBe(
      true,
    )
  })

  it('rejects a non-UUID fieldId binding', () => {
    const errors = validateChartSpec(
      baseSpec({
        fields: { ...baseSpec().fields, y: { fieldId: 'not-a-uuid' } },
      }),
    )

    expect(errors.some((e) => e.field === 'spec.fields.y.fieldId')).toBe(true)
  })

  it('rejects a series colour outside the approved palette', () => {
    const errors = validateChartSpec(
      baseSpec({
        display: {
          ...baseSpec().display,
          series: [{ identifier: 'Rep 1', label: 'Rep 1', color: '#FF00FF' }],
        },
      }),
    )

    expect(errors.some((e) => e.code === 'invalid_palette')).toBe(true)
  })

  it('accepts a palette colour case-insensitively', () => {
    const errors = validateChartSpec(
      baseSpec({
        display: {
          ...baseSpec().display,
          series: [{ identifier: 'Rep 1', label: 'Rep 1', color: '#006edc' }],
        },
      }),
    )

    expect(errors).toEqual([])
  })

  it('rejects error bars without a basis', () => {
    const errors = validateChartSpec({
      ...baseSpec(),
      overlays: {
        errorBars: {
          fieldId: COL_ERR,
          basis: 'magic',
        },
      },
    })

    expect(errors.some((e) => e.field === 'spec.overlays.errorBars')).toBe(true)
  })

  it('rejects a missing y field binding', () => {
    const errors = validateChartSpec({
      ...baseSpec(),
      fields: {
        ...baseSpec().fields,
        y: null,
      },
    })

    expect(errors.some((e) => e.field === 'spec.fields.y')).toBe(true)
  })

  it('rejects SCI-04 overlay and typeParam violations', () => {
    expect(
      validateChartSpec(
        baseSpec({
          overlays: { errorBars: null, fit: { method: 'ols', degree: 5 } },
        }),
      ).some((e) => e.field === 'spec.overlays.fit'),
    ).toBe(true)
    expect(
      validateChartSpec(
        baseSpec({
          overlays: {
            errorBars: null,
            fit: { method: 'ols', degree: 1 },
            references: [{ kind: 'hline', value: Number.NaN, label: 'LLOQ' }],
          },
        }),
      ).some((e) => e.field?.startsWith('spec.overlays.references')),
    ).toBe(true)
    expect(
      validateChartSpec(
        baseSpec({
          type: 'strip',
          fields: { ...baseSpec().fields, x: null },
          typeParams: { strip: { jitter: 4 } },
        }),
      ).some((e) => e.field === 'spec.typeParams.strip.jitter'),
    ).toBe(true)
    expect(
      validateChartSpec({
        ...baseSpec(),
        type: 'summary',
        typeParams: { summary: { statistic: 'mode' } },
      }).some((e) => e.field === 'spec.typeParams.summary.statistic'),
    ).toBe(true)
    expect(
      validateChartSpec({
        ...baseSpec(),
        type: 'bar',
        typeParams: { bar: { stacking: 'overlay' } },
      }).some((e) => e.field === 'spec.typeParams.bar.stacking'),
    ).toBe(true)
    expect(
      validateChartSpec(
        baseSpec({
          overlays: {
            errorBars: {
              source: 'field',
              basis: 'custom',
              lowerFieldId: COL_ERR,
            },
          },
        }),
      ).some((e) => e.field === 'spec.overlays.errorBars'),
    ).toBe(true)
    expect(
      validateChartSpec(
        baseSpec({
          overlays: { errorBars: null, fit: { method: 'ols', degree: 4 } },
        }),
      ),
    ).toEqual([])
  })
})

describe('persisted chart validation compatibility', () => {
  it('retains diagnostic order across independent invalid fields', () => {
    const errors = validateChartSpec({
      specVersion: 99,
      type: 'pie',
      datasets: [{ datasetId: 'bad', datasetVersionId: 'also-bad' }],
      fields: { y: null },
      filters: [{ fieldId: 'bad', op: 'bad' }],
      transformations: [{ kind: 'bad', params: null }],
      typeParams: [],
      display: {
        axes: { x: { scale: 'bad', label: 2, unit: false }, y: null },
        series: [],
      },
      overlays: { errorBars: { basis: 'bad', multiplier: 0 } },
    })

    expect(errors.map(({ code, field }) => ({ code, field }))).toEqual([
      { code: 'unsupported_spec_version', field: 'spec.specVersion' },
      { code: 'unsupported_type', field: 'spec.type' },
      {
        code: 'invalid_dataset_reference',
        field: 'spec.datasets[0].datasetId',
      },
      { code: 'missing_field', field: 'spec.fields.y' },
      { code: 'invalid_value', field: 'spec.filters[0]' },
      { code: 'invalid_value', field: 'spec.filters[0].op' },
      { code: 'invalid_value', field: 'spec.transformations[0].kind' },
      { code: 'invalid_value', field: 'spec.transformations[0].params' },
      { code: 'invalid_shape', field: 'spec.typeParams' },
      { code: 'invalid_value', field: 'spec.display.axes.x.label' },
      { code: 'invalid_value', field: 'spec.display.axes.x.scale' },
      { code: 'invalid_value', field: 'spec.display.axes.x.unit' },
      { code: 'invalid_shape', field: 'spec.display.axes.y' },
      { code: 'invalid_value', field: 'spec.overlays.errorBars' },
      { code: 'invalid_value', field: 'spec.overlays.errorBars.multiplier' },
    ])
  })

  it('does not tighten partial historical display metadata or mutate extension keys', () => {
    const metadata = Object.fromEntries([
      ['__proto__', { scientific: 'retained' }],
    ])

    const spec = {
      ...baseSpec(),
      fields: { x: { fieldId: COL_DAYS }, y: { fieldId: COL_GCN } },
      typeParams: null,
      display: {
        axes: { x: { scale: 'linear', label: null }, y: { scale: 'linear' } },
        series: [],
      },
      scientific: metadata,
    }

    expect(validateChartSpec(spec)).toEqual([])
    expect(Object.hasOwn(spec.fields, 'series')).toBe(false)
    expect(Object.hasOwn(spec.display.axes.y, 'unit')).toBe(false)
    expect(
      Object.getOwnPropertyDescriptor(spec.scientific, '__proto__')?.value,
    ).toEqual({ scientific: 'retained' })
    expect(
      validateChartPayload({
        title: 'Retained evidence',
        spec,
        frozen: {
          frozenAt: 'historical',
          frozenByUserId: 'user',
          datasetProvenance: [],
          data: {},
        },
      }),
    ).toEqual([])
  })
})

describe('validateChartPayload', () => {
  it('accepts an empty draft payload', () => {
    expect(validateChartPayload({})).toEqual([])
  })

  it('rejects a payload missing a title', () => {
    const errors = validateChartPayload({ spec: baseSpec() })
    expect(errors.some((e) => e.field === 'title')).toBe(true)
  })

  it('rejects a non-object payload', () => {
    expect(
      validateChartPayload('nope').some((e) => e.code === 'invalid_shape'),
    ).toBe(true)
  })
})

describe('applyFilters', () => {
  it('passes all rows when no filters', () => {
    expect(applyFilters(ROWS, [])).toHaveLength(ROWS.length)
    expect(applyFilters(ROWS, [])).toBe(ROWS)
  })
  it('filters by a numeric gt predicate', () => {
    const out = applyFilters(ROWS, [{ fieldId: COL_DAYS, op: 'gt', value: 0 }])
    expect(out.every((r) => Number(r[COL_DAYS]) > 0)).toBe(true)
  })
  it('filters by a between predicate', () => {
    const out = applyFilters(ROWS, [
      { fieldId: COL_GCN, op: 'between', value: [1.7e8, 1.9e8] },
    ])

    expect(
      out.every(
        (r) => Number(r[COL_GCN]) >= 1.7e8 && Number(r[COL_GCN]) <= 1.9e8,
      ),
    ).toBe(true)
  })
  it('filters by an eq predicate on text', () => {
    const out = applyFilters(ROWS, [
      { fieldId: COL_REP, op: 'eq', value: 'Rep 1' },
    ])

    expect(out.every((r) => r[COL_REP] === 'Rep 1')).toBe(true)
  })
})

describe('materialiseChart', () => {
  it('joins a line in x order whatever order the rows came in', () => {
    const rows = [
      { [COL_DAYS]: 7, [COL_GCN]: 3, [COL_REP]: 'Rep 1' },
      { [COL_DAYS]: 0, [COL_GCN]: 1, [COL_REP]: 'Rep 1' },
      { [COL_DAYS]: 3, [COL_GCN]: 2, [COL_REP]: 'Rep 1' },
      { [COL_DAYS]: 3, [COL_GCN]: 9, [COL_REP]: 'Rep 2' },
      { [COL_DAYS]: 1, [COL_GCN]: 8, [COL_REP]: 'Rep 2' },
    ]

    const spec = baseSpec({
      fields: { ...baseSpec().fields, series: { fieldId: COL_REP } },
      display: {
        ...baseSpec().display,
        axes: {
          ...baseSpec().display.axes,
          y: { label: 'GCN per mL', scale: 'linear', unit: 'copies/mL' },
        },
      },
    })

    const chart = materialiseChart(spec, COLUMNS, rows)

    expect(chart.series.map((s) => s.points.map((p) => p.x))).toEqual([
      [0, 3, 7],
      [1, 3],
    ])
    expect(chart.series[0]?.points.map((p) => p.y)).toEqual([1, 2, 3])
  })

  it('lists numbered series in number order and leaves other names in row order', () => {
    const order = (names: string[]) => {
      const spec = baseSpec({
        fields: { ...baseSpec().fields, series: { fieldId: COL_REP } },
        display: {
          ...baseSpec().display,
          axes: {
            ...baseSpec().display.axes,
            y: { label: 'GCN per mL', scale: 'linear', unit: 'copies/mL' },
          },
        },
      })

      return materialiseChart(
        spec,
        COLUMNS,
        names.map((name) => ({ [COL_DAYS]: 1, [COL_GCN]: 1, [COL_REP]: name })),
      ).series.map((s) => s.identifier)
    }

    expect(order(['V10', 'V02', 'V01'])).toEqual(['V01', 'V02', 'V10'])
    expect(order(['Low', 'Medium', 'High'])).toEqual(['Low', 'Medium', 'High'])
    expect(order(['V02', 'Control', 'V01'])).toEqual(['V02', 'Control', 'V01'])
  })

  it('keeps row order on a connected scatter, which is a path on purpose', () => {
    const rows = [
      { [COL_DAYS]: 7, [COL_GCN]: 3 },
      { [COL_DAYS]: 0, [COL_GCN]: 1 },
    ]

    const chart = materialiseChart(
      baseSpec({
        type: 'connected_scatter',
        display: {
          ...baseSpec().display,
          axes: {
            ...baseSpec().display.axes,
            y: { label: 'GCN per mL', scale: 'linear', unit: 'copies/mL' },
          },
        },
      }),
      COLUMNS,
      rows,
    )

    expect(chart.series[0]?.points.map((p) => p.x)).toEqual([7, 0])
  })

  it('draws one strip group per category chosen for X', () => {
    const spec = baseSpec({
      type: 'strip',
      fields: {
        ...baseSpec().fields,
        x: { fieldId: COL_REP },
        series: null,
      },
    })

    const chart = materialiseChart(spec, COLUMNS, ROWS)

    expect(chart.state.kind).toBe('ok')
    expect(chart.series.map((series) => series.identifier)).toEqual([
      'Rep 1',
      'Rep 2',
    ])
    expect(chart.series[0]?.points).toHaveLength(2)
  })

  it('retains raw scientific keys and native category labels at the public row boundary', () => {
    const nested = Object.fromEntries([['__proto__', { value: 5 }]])

    const row = Object.fromEntries([
      [COL_DAYS, 1],
      [COL_GCN, 5],
      [COL_REP, nested],
      ['__proto__', nested],
    ])

    const spec = baseSpec({
      fields: { ...baseSpec().fields, series: { fieldId: COL_REP } },
    })

    const chart = materialiseChart(spec, COLUMNS, [row])

    expect(chart.state.kind).toBe('ok')
    expect(chart.rows[0]).toBe(row)
    expect(chart.rows[0]?.['__proto__']).toBe(nested)
    expect(Object.hasOwn(nested, '__proto__')).toBe(true)
    expect(chart.series.map((series) => series.identifier)).toEqual([
      '[object Object]',
    ])
    expect(chart.series[0]?.points[0]?.y).toBe(5)
  })

  it('counts missing and non-finite cells without changing boolean and numeric-text conversion', () => {
    const values = [
      NaN,
      Infinity,
      -Infinity,
      undefined,
      null,
      false,
      true,
      '2.5',
      '',
      {},
    ]

    const rows = values.map((value, index) => ({
      [COL_DAYS]: index + 1,
      [COL_GCN]: value,
    }))

    const spec = baseSpec({
      display: {
        ...baseSpec().display,
        axes: { x: { scale: 'linear' }, y: { scale: 'linear' } },
      },
    })

    const chart = materialiseChart(spec, COLUMNS, rows)

    expect(chart.state.kind).toBe('ok')
    expect(chart.series[0]?.points.map((point) => point.y)).toEqual([
      null,
      null,
      null,
      null,
      null,
      0,
      1,
      2.5,
      null,
      null,
    ])
    expect(chart.droppedPoints).toBe(7)
    expect(chart.rows[3]?.[COL_GCN]).toBeUndefined()
    expect(Object.hasOwn(chart.rows[3] ?? {}, COL_GCN)).toBe(true)
  })

  it('reports unavailable field bindings before decoding unused raw data', () => {
    const rows = [{ unsupported: Symbol('raw input') }]
    expect(materialiseChart(baseSpec(), [], rows).state).toEqual({
      kind: 'missing_field',
      fields: ['x', 'y'],
    })
    expect(materialiseFacetedCharts(baseSpec(), [], rows)).toEqual({
      panels: [],
      total: 0,
    })
  })

  it('groups rows into series by the series field', () => {
    const spec = baseSpec({
      fields: {
        ...baseSpec().fields,
        series: { fieldId: COL_REP },
      },
    })

    const m = materialiseChart(spec, COLUMNS, ROWS)
    expect(m.state.kind).toBe('ok')
    expect(m.series.map((s) => s.identifier).sort()).toEqual(['Rep 1', 'Rep 2'])
    expect(m.series[0].points).toHaveLength(2)
  })

  it('uses one-based row positions when no X field is mapped', () => {
    const spec = baseSpec({
      fields: { ...baseSpec().fields, x: null, series: null },
    })

    const materialised = materialiseChart(spec, COLUMNS, ROWS)

    expect(materialised.state.kind).toBe('ok')
    expect(materialised.series[0]?.points.map((point) => point.x)).toEqual([
      1, 2, 3, 4,
    ])
  })

  it('reports a missing_field state when a mapped field is gone', () => {
    const spec = baseSpec()
    const m = materialiseChart(spec, [], ROWS)
    expect(m.state.kind).toBe('missing_field')

    if (m.state.kind === 'missing_field') {
      expect(m.state.fields).toContain('x')
      expect(m.state.fields).toContain('y')
    }
  })

  it('never rescues a retired fieldId through a matching label', () => {
    const impostor: ChartColumn[] = [
      {
        id: '0198d970-e266-4000-8000-000000000099',
        label: 'Time (days)',
        logicalType: 'integer',
      },
      {
        id: '0198d970-e266-4000-8000-000000000098',
        label: 'GCN per mL',
        logicalType: 'decimal',
      },
    ]

    const m = materialiseChart(baseSpec(), impostor, ROWS)
    expect(m.state.kind).toBe('missing_field')

    if (m.state.kind === 'missing_field') {
      expect(m.state.fields).toContain('x')
      expect(m.state.fields).toContain('y')
    }
  })

  it('reports an empty_dataset state when filters remove every row', () => {
    const spec = baseSpec({
      filters: [{ fieldId: COL_DAYS, op: 'gt', value: 999 }],
    })

    const m = materialiseChart(spec, COLUMNS, ROWS)
    expect(m.state.kind).toBe('empty_dataset')
  })

  it('reports log_scale_invalid when a log axis maps non-positive values', () => {
    const spec = baseSpec({
      display: {
        ...baseSpec().display,
        axes: {
          x: { label: 'Time (days)', scale: 'linear' },
          y: { label: 'GCN per mL', scale: 'log' },
        },
      },
    })

    const rowsWithZero = [
      ...ROWS,
      { [COL_DAYS]: 14, [COL_GCN]: 0, [COL_REP]: 'Rep 1', [COL_ERR]: 0 },
    ]

    const m = materialiseChart(spec, COLUMNS, rowsWithZero)
    expect(m.state.kind).toBe('log_scale_invalid')

    if (m.state.kind === 'log_scale_invalid') {
      expect(m.state.axis).toBe('y')
      expect(m.state.invalidCount).toBe(1)
    }
  })

  it('attaches error-bar values when overlays.errorBars is set', () => {
    const spec = baseSpec({
      overlays: {
        errorBars: { fieldId: COL_ERR, basis: 'sd' },
      },
    })

    const m = materialiseChart(spec, COLUMNS, ROWS)
    expect(m.state.kind).toBe('ok')
    expect(m.series[0].points.every((p) => Number.isFinite(p.yError))).toBe(
      true,
    )
  })

  it('reports missing_field when an error-bar field is retired', () => {
    const spec = baseSpec({
      overlays: {
        errorBars: { fieldId: COL_ERR, basis: 'sd' },
      },
    })

    const m = materialiseChart(
      spec,
      COLUMNS.filter((c) => c.id !== COL_ERR),
      ROWS,
    )

    expect(m.state.kind).toBe('missing_field')

    if (m.state.kind === 'missing_field')
      expect(m.state.fields).toContain('errorBars')
  })

  it('uses palette colours in order when display.series is unconfigured', () => {
    const spec = baseSpec({
      fields: {
        ...baseSpec().fields,
        series: { fieldId: COL_REP },
      },
    })

    const m = materialiseChart(spec, COLUMNS, ROWS)
    expect(m.series.map((s) => s.color)).toEqual([
      CHART_PALETTE[0].toLowerCase(),
      CHART_PALETTE[1].toLowerCase(),
    ])
  })
})

describe('formatScientific', () => {
  it('formats large magnitudes with exponential notation', () => {
    expect(formatScientific(2.31e8)).toBe('2.31e8')
  })
  it('formats zero', () => {
    expect(formatScientific(0)).toBe('0')
  })
  it('formats a plain integer', () => {
    expect(formatScientific(7)).toBe('7')
  })
  it('returns a dash for non-finite values', () => {
    expect(formatScientific(null)).toBe('—')
    expect(formatScientific(NaN)).toBe('—')
  })
})

describe('SCI-01 distribution chart types', () => {
  const DIST_COLUMNS: ChartColumn[] = [
    {
      id: COL_DAYS,
      label: 'Time (h)',
      logicalType: 'integer',
    },
    {
      id: COL_GCN,
      label: 'Recovery (%)',
      logicalType: 'decimal',
    },
    {
      id: COL_REP,
      label: 'Condition',
      logicalType: 'text',
    },
  ]

  const DIST_ROWS = [
    { [COL_DAYS]: 0, [COL_GCN]: 100, [COL_REP]: '4C' },
    { [COL_DAYS]: 24, [COL_GCN]: 97, [COL_REP]: '4C' },
    { [COL_DAYS]: 48, [COL_GCN]: 95, [COL_REP]: '4C' },
    { [COL_DAYS]: 72, [COL_GCN]: 93, [COL_REP]: '4C' },
    { [COL_DAYS]: 0, [COL_GCN]: 88, [COL_REP]: '20C' },
    { [COL_DAYS]: 24, [COL_GCN]: 84, [COL_REP]: '20C' },
    { [COL_DAYS]: 48, [COL_GCN]: 80, [COL_REP]: '20C' },
    { [COL_DAYS]: 72, [COL_GCN]: 70, [COL_REP]: '20C' },
  ]

  function distSpec(overrides: Partial<ChartSpec>): ChartSpec {
    return baseSpec({
      display: {
        axes: {
          x: { label: 'Group', scale: 'linear' },
          y: { label: 'Recovery (%)', scale: 'linear' },
        },
        series: [],
        legend: { visible: true },
        annotations: [],
      },
      ...overrides,
    })
  }

  it('validates per-type field rules', () => {
    const histogram = distSpec({
      type: 'histogram',
      typeParams: { histogram: { bins: 10 } },
      fields: { ...baseSpec().fields, x: null },
    })

    expect(
      validateChartSpec({
        ...histogram,
        fields: {
          ...histogram.fields,
          x: { fieldId: COL_DAYS },
        },
      }),
    ).toContainEqual(
      expect.objectContaining({
        code: 'invalid_value',
        field: 'spec.fields.x',
      }),
    )
    expect(validateChartSpec(histogram)).toEqual([])

    const heatmap = distSpec({
      type: 'heatmap',
      fields: {
        x: { fieldId: COL_REP },
        y: { fieldId: COL_GCN },
        series: null,
        color: null,
        size: null,
        facet: null,
      },
      typeParams: {
        heatmap: { aggregate: 'count', valueField: null, xBins: 10, yBins: 10 },
      },
    })

    expect(validateChartSpec(heatmap)).toEqual([])
    expect(
      validateChartSpec({
        ...heatmap,
        overlays: {
          errorBars: {
            fieldId: COL_ERR,
            basis: 'custom',
            multiplier: 1,
          },
        },
      }),
    ).toContainEqual(
      expect.objectContaining({ field: 'spec.overlays.errorBars' }),
    )

    expect(
      validateChartSpec({
        ...heatmap,
        typeParams: { heatmap: { aggregate: 'mean', valueField: null } },
      }),
    ).toContainEqual(
      expect.objectContaining({
        field: 'spec.typeParams.heatmap.valueField',
        code: 'missing_field',
      }),
    )

    const annotated = distSpec({
      display: {
        axes: {
          x: { label: 'x', scale: 'linear' },
          y: { label: 'y', scale: 'linear' },
        },
        series: [],
        legend: { visible: true },
        annotations: [{ x: 1, y: 2, label: 'peak' }],
      },
    })

    expect(validateChartSpec(annotated)).toEqual([])
    expect(
      validateChartSpec({
        ...annotated,
        type: 'box',
        fields: { ...annotated.fields, x: null },
        typeParams: { box: {} },
      }),
    ).toContainEqual(
      expect.objectContaining({ field: 'spec.display.annotations' }),
    )
  })

  it('bins histograms with shared edges across groups', () => {
    const spec = distSpec({
      type: 'histogram',
      fields: {
        ...baseSpec().fields,
        x: null,
        series: { fieldId: COL_REP },
      },
      typeParams: { histogram: { bins: 3 } },
    })

    const m = materialiseChart(spec, DIST_COLUMNS, DIST_ROWS)
    expect(m.state.kind).toBe('ok')
    expect(m.bins?.edges.map((e) => Math.round(e))).toEqual([70, 80, 90, 100])

    const byKey = Object.fromEntries(
      m.series.map((s) => [s.identifier, s.points.map((p) => p.y)]),
    )

    expect(byKey['4C']).toEqual([0, 0, 4])
    expect(byKey['20C']).toEqual([1, 3, 0])
    expect(m.droppedPoints).toBe(0)
  })

  it('counts dropped non-numeric values instead of binning them as zero', () => {
    const spec = distSpec({
      type: 'histogram',
      fields: { ...baseSpec().fields, x: null },
      typeParams: { histogram: { bins: 2 } },
    })

    const m = materialiseChart(spec, DIST_COLUMNS, [
      { [COL_DAYS]: 0, [COL_GCN]: 1, [COL_REP]: '4C' },
      { [COL_DAYS]: 0, [COL_GCN]: 'oops', [COL_REP]: '4C' },
      { [COL_DAYS]: 0, [COL_GCN]: null, [COL_REP]: '4C' },
    ])

    expect(m.droppedPoints).toBe(2)
  })

  it('orders box groups by value when the grouping column is a number, and leaves text groups as they come', () => {
    const rows = [
      { [COL_DAYS]: 10, [COL_GCN]: 5, [COL_REP]: 'b' },
      { [COL_DAYS]: 1, [COL_GCN]: 4, [COL_REP]: 'a' },
      { [COL_DAYS]: 3, [COL_GCN]: 6, [COL_REP]: 'b' },
      { [COL_DAYS]: 10, [COL_GCN]: 7, [COL_REP]: 'a' },
    ]

    const boxBy = (seriesId: string) =>
      materialiseChart(
        distSpec({
          type: 'box',
          fields: {
            ...baseSpec().fields,
            x: null,
            series: { fieldId: seriesId },
          },
          typeParams: { box: { showOutliers: true } },
        }),
        DIST_COLUMNS,
        rows.map((row) => ({ ...row, [COL_GCN]: row[COL_GCN] })),
      ).series.map((s) => s.identifier)

    expect(boxBy(COL_DAYS)).toEqual(['1', '3', '10'])
    expect(boxBy(COL_REP)).toEqual(['b', 'a'])
  })

  it('computes Tukey box statistics with linear-interpolation quartiles', () => {
    const spec = distSpec({
      type: 'box',
      fields: {
        ...baseSpec().fields,
        x: null,
        series: { fieldId: COL_REP },
      },
      typeParams: { box: { showOutliers: true } },
    })

    const m = materialiseChart(spec, DIST_COLUMNS, DIST_ROWS)

    const byKey = Object.fromEntries(
      m.series.map((s) => [s.identifier, s.points[0].box]),
    )

    expect(byKey['4C']).toMatchObject({
      lo: 93,
      q1: 94.5,
      median: 96,
      q3: 97.75,
      hi: 100,
      n: 4,
    })
    expect(byKey['20C']).toMatchObject({
      lo: 70,
      q1: 77.5,
      median: 82,
      q3: 85,
      hi: 88,
      n: 4,
    })
    expect(m.series[0].points[0].x).toBe(1)
  })

  it('flags outliers outside the 1.5×IQR fences', () => {
    const spec = distSpec({
      type: 'box',
      fields: {
        ...baseSpec().fields,
        x: null,
        series: { fieldId: COL_REP },
      },
      typeParams: {},
    })

    const rows = [
      ...DIST_ROWS,
      { [COL_DAYS]: 96, [COL_GCN]: 10, [COL_REP]: '4C' },
    ]

    const m = materialiseChart(spec, DIST_COLUMNS, rows)
    const box4c = m.series.find((s) => s.identifier === '4C')?.points[0]?.box
    expect(box4c?.outliers).toEqual([10])
    expect(box4c?.n).toBe(5)
  })

  it('aggregates heatmaps into labelled count grids', () => {
    const spec = distSpec({
      type: 'heatmap',
      fields: {
        x: { fieldId: COL_REP },
        y: { fieldId: COL_DAYS },
        series: null,
        color: null,
        size: null,
        facet: null,
      },
      typeParams: {
        heatmap: { aggregate: 'count', valueField: null, yBins: 2 },
      },
    })

    const m = materialiseChart(spec, DIST_COLUMNS, DIST_ROWS)
    expect(m.state.kind).toBe('ok')
    expect(m.heatmap).toBeDefined()
    expect(m.heatmap?.xLabels).toEqual(['20C', '4C'])
    expect(m.heatmap?.yLabels).toHaveLength(2)
    expect(m.heatmap?.cells.every((c) => c.value === 2)).toBe(true)
    expect(m.heatmap?.min).toBe(2)
    expect(m.heatmap?.max).toBe(2)
    expect(m.series).toEqual([])
  })

  it('reports a missing dimension instead of throwing when a heatmap has no X', () => {
    const spec = distSpec({
      type: 'heatmap',
      fields: { ...baseSpec().fields, x: null },
      typeParams: { heatmap: { aggregate: 'count', valueField: null } },
    })

    const m = materialiseChart(spec, DIST_COLUMNS, DIST_ROWS)
    expect(m.state).toEqual({ kind: 'missing_field', fields: ['x'] })
    expect(m.series).toEqual([])
    expect(m.heatmap).toBeUndefined()
  })

  it('counts an omitted heatmap row once even when both dimensions are invalid', () => {
    const spec = distSpec({
      type: 'heatmap',
      fields: {
        x: { fieldId: COL_DAYS },
        y: { fieldId: COL_GCN },
        series: null,
        color: null,
        size: null,
        facet: null,
      },
      typeParams: {
        heatmap: { aggregate: 'count', valueField: null },
      },
    })

    const m = materialiseChart(spec, DIST_COLUMNS, [
      { [COL_DAYS]: 0, [COL_GCN]: 1 },
      { [COL_DAYS]: 10, [COL_GCN]: 3 },
      { [COL_DAYS]: 0, [COL_GCN]: null },
      { [COL_DAYS]: null, [COL_GCN]: 2 },
      { [COL_DAYS]: null, [COL_GCN]: 'oops' }, // invalid in BOTH dimensions
    ])

    expect(m.state.kind).toBe('ok')

    expect(m.droppedPoints).toBe(3)
    expect(m.heatmap).toBeDefined()
    expect(m.heatmap?.cells.reduce((a, c) => a + c.count, 0)).toBe(2)
  })

  it('lists every ChartSpec field id including heatmap valueField', () => {
    const spec = distSpec({
      type: 'heatmap',
      fields: {
        x: { fieldId: COL_REP },
        y: { fieldId: COL_DAYS },
        series: null,
        color: null,
        size: null,
        facet: null,
      },
      filters: [{ fieldId: COL_REP, op: 'eq', value: '4C' }],
      typeParams: {
        heatmap: {
          aggregate: 'mean',
          valueField: { fieldId: COL_GCN },
        },
      },
    })

    expect(chartSpecReferencedFieldIds(spec)).toEqual(
      [COL_DAYS, COL_GCN, COL_REP].sort(),
    )
  })

  it('means a heatmap over a third numeric value field', () => {
    const spec = distSpec({
      type: 'heatmap',
      fields: {
        x: { fieldId: COL_REP },
        y: { fieldId: COL_DAYS },
        series: null,
        color: null,
        size: null,
        facet: null,
      },
      typeParams: {
        heatmap: {
          aggregate: 'mean',
          valueField: { fieldId: COL_GCN },
          yBins: 2,
        },
      },
    })

    const live = materialiseChart(spec, DIST_COLUMNS, DIST_ROWS)
    expect(live.state.kind).toBe('ok')
    expect(live.heatmap?.aggregate).toBe('mean')
    expect(live.heatmap?.cells.some((cell) => cell.value !== null)).toBe(true)

    const missingValue = materialiseChart(
      spec,
      DIST_COLUMNS.filter((column) => column.id !== COL_GCN),
      DIST_ROWS,
    )

    expect(missingValue.state).toEqual({
      kind: 'missing_field',
      fields: ['value'],
    })
  })

  it('facets charts into sorted small multiples with an honest total', () => {
    const spec = distSpec({
      fields: {
        ...baseSpec().fields,
        x: null,
        facet: { fieldId: COL_REP },
      },
      typeParams: { box: {} },
      type: 'box',
    })

    const result = materialiseFacetedCharts(spec, DIST_COLUMNS, DIST_ROWS)
    expect(result.total).toBe(2)
    expect(result.panels.map((p) => p.value)).toEqual(['20C', '4C'])

    for (const panel of result.panels) {
      expect(panel.chart.state.kind).toBe('ok')
      expect(panel.chart.series).toHaveLength(1)
    }
  })
})
