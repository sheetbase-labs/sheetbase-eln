import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { ChartConfigurator } from '#/components/viz/chart-configurator'
import {
  CHART_ROLES,
  checkAssignment,
  columnsForRole,
} from '#/lib/chart-encodings'
import { CHART_SPEC_VERSION } from '#/lib/chart-spec'
import type { ChartColumn, ChartSpec, ChartType } from '#/lib/chart-spec'
import type { CanonicalDatasetSource } from '#/lib/chart-data'

afterEach(cleanup)

const TIME_ID = 'aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa01'
const PH_ID = 'aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa02'
const BUFFER_ID = 'aaaaaaaa-aaaa-1aaa-8aaa-aaaaaaaaaa03'

const COLUMNS: ChartColumn[] = [
  { id: TIME_ID, label: 'Time (h)', logicalType: 'decimal' },
  { id: PH_ID, label: 'pH', logicalType: 'decimal' },
  { id: BUFFER_ID, label: 'Buffer', logicalType: 'category' },
]

const SOURCE: CanonicalDatasetSource = {
  datasetId: '11111111-1111-1111-8111-111111111111',
  name: 'Stability',
  workspaceId: '00000000-0000-4000-8000-00000000ffff',
  schemaVersionId: '00000000-0000-4000-8000-00000000fffe',
  schemaVersionNumber: 1,
  revision: 1,
  columns: COLUMNS,
}

function baseSpec(type: ChartType = 'scatter'): ChartSpec {
  return {
    specVersion: CHART_SPEC_VERSION,
    type,
    datasets: [{ datasetId: SOURCE.datasetId }],
    fields: {
      x: { fieldId: TIME_ID },
      y: { fieldId: PH_ID },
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
        x: { label: 'Time (h)', scale: 'linear' },
        y: { label: 'pH', scale: 'linear' },
      },
      series: [{ identifier: 'all', label: 'all', color: '#006EDC' }],
      legend: { visible: true },
    },
    overlays: { errorBars: null },
  }
}

function Harness({
  initial,
  emitted,
}: {
  initial: ChartSpec
  emitted: ChartSpec[]
}) {
  const [spec, setSpec] = useState(initial)

  return (
    <ChartConfigurator
      source={SOURCE}
      spec={spec}
      onSpecChange={(next) => {
        emitted.push(next)
        setSpec(next)
      }}
    />
  )
}

function renderConfigurator(initial = baseSpec()) {
  const emitted: ChartSpec[] = []
  const { container } = render(<Harness initial={initial} emitted={emitted} />)

  return { emitted, view: within(container) }
}

async function pickField(field: HTMLElement, label: string) {
  await userEvent.click(field)
  await userEvent.click(await screen.findByRole('option', { name: label }))
}

describe('chart builder left panel', () => {
  it('names every chart type in one grouped picker', async () => {
    const { emitted, view } = renderConfigurator()
    const picker = view.getByLabelText('Chart type')

    expect(picker.querySelectorAll('option')).toHaveLength(13)
    expect(
      [...picker.querySelectorAll('optgroup')].map((group) => group.label),
    ).toEqual(['Lines and points', 'Bars', 'Spread of values', 'Grid'])
    expect(view.queryAllByRole('radio')).toHaveLength(0)

    await userEvent.selectOptions(picker, 'box')

    expect(emitted.at(-1)?.type).toBe('box')
    expect(view.queryByLabelText('X axis field')).toBeNull()
  })

  it('chooses each column in one place', () => {
    const { view } = renderConfigurator()

    for (const label of [
      'X axis field',
      'Y axis field',
      'Group by',
      'Colour field',
      'Size field',
      'Facet field',
    ])
      expect(view.getAllByLabelText(label)).toHaveLength(1)
  })

  it('folds away lines, bands and summaries on charts they do not fit', () => {
    const { view } = renderConfigurator(baseSpec('box'))

    expect(view.queryByRole('button', { name: /Lines and bands/ })).toBeNull()
    expect(view.queryByRole('button', { name: /Summarise/ })).toBeNull()
    expect(view.queryByLabelText('Size field')).toBeNull()
    cleanup()

    const scatter = renderConfigurator()
    expect(scatter.view.queryByLabelText('Linear fit')).toBeNull()
    fireEvent.click(
      scatter.view.getByRole('button', { name: /Lines and bands/ }),
    )
    expect(scatter.view.getByLabelText('Linear fit')).toBeTruthy()
  })

  it('opens a group that already changes the chart and says what it does', () => {
    const initial = baseSpec()
    initial.overlays = {
      errorBars: null,
      fit: { method: 'ols', degree: 1, showBand: true, showEquation: true },
    }
    const { view } = renderConfigurator(initial)

    expect(
      view.getByRole('button', { name: /Lines and bands/ }).textContent,
    ).toContain('Fit')
    expect(view.getByLabelText('Linear fit')).toBeTruthy()
  })

  it('keeps the spec unchanged when the role has no such encoding', () => {
    const { emitted, view } = renderConfigurator(baseSpec('heatmap'))

    expect(view.queryByLabelText('Colour field')).toBeNull()
    expect(view.queryByLabelText('Size field')).toBeNull()
    expect(emitted).toHaveLength(0)
    expect(checkAssignment('colour', COLUMNS[2], 'heatmap')).toEqual({
      ok: false,
      reason: expect.stringMatching(/heatmap/i),
    })
  })

  it('reaches every role through the keyboard-only controls', async () => {
    const { emitted, view } = renderConfigurator()

    await pickField(view.getByLabelText('X axis field'), 'Time (h)')
    await pickField(view.getByLabelText('Y axis field'), 'pH')
    await pickField(view.getByLabelText('Colour field'), 'Buffer')
    await pickField(view.getByLabelText('Size field'), 'Time (h)')
    await pickField(view.getByLabelText('Facet field'), 'Buffer')

    const spec = emitted.at(-1)
    expect(spec?.fields.x?.fieldId).toBe(TIME_ID)
    expect(spec?.fields.y.fieldId).toBe(PH_ID)
    expect(spec?.fields.color?.fieldId).toBe(BUFFER_ID)
    expect(spec?.fields.size?.fieldId).toBe(TIME_ID)
    expect(spec?.fields.facet?.fieldId).toBe(BUFFER_ID)

    for (const role of CHART_ROLES)
      expect(columnsForRole(role, COLUMNS, 'scatter').length > 0).toBe(true)
  })

  it('edits and removes annotations through the controlled DOM without changing another annotation', () => {
    const initial = baseSpec()
    initial.display.annotations = [
      { x: 1, y: 2, label: 'First' },
      { x: 3, y: 4, label: 'Second' },
    ]
    const { view } = renderConfigurator(initial)

    fireEvent.change(view.getByLabelText('Annotation 1 x'), {
      target: { value: '1.5' },
    })
    fireEvent.change(view.getByLabelText('Annotation 1 y'), {
      target: { value: '-2' },
    })
    fireEvent.change(view.getByLabelText('Annotation 1 label'), {
      target: { value: 'Updated' },
    })

    expect(view.getByLabelText('Annotation 1 x')).toHaveProperty('value', '1.5')
    expect(view.getByLabelText('Annotation 1 y')).toHaveProperty('value', '-2')
    expect(view.getByLabelText('Annotation 1 label')).toHaveProperty(
      'value',
      'Updated',
    )
    expect(view.getByLabelText('Annotation 2 x')).toHaveProperty('value', '3')
    expect(view.getByLabelText('Annotation 2 y')).toHaveProperty('value', '4')
    expect(view.getByLabelText('Annotation 2 label')).toHaveProperty(
      'value',
      'Second',
    )

    fireEvent.click(view.getByRole('button', { name: 'Remove annotation 1' }))
    expect(view.getByLabelText('Annotation 1 label')).toHaveProperty(
      'value',
      'Second',
    )
    expect(view.queryByLabelText('Annotation 2 label')).toBeNull()
  })

  it('keeps duplicate annotations editable through positional removal and caller replacement', () => {
    const initial = baseSpec()
    initial.display.annotations = [
      { x: 1, y: 2, label: 'Duplicate' },
      { x: 1, y: 2, label: 'Duplicate' },
    ]

    function configurator(spec: ChartSpec) {
      return (
        <ChartConfigurator
          source={SOURCE}
          spec={spec}
          onSpecChange={(next) => rerender(configurator(next))}
        />
      )
    }

    const { container, rerender } = render(configurator(initial))
    const view = within(container)

    fireEvent.change(view.getByLabelText('Annotation 2 x'), {
      target: { value: '3' },
    })
    fireEvent.change(view.getByLabelText('Annotation 2 y'), {
      target: { value: '4' },
    })
    expect(view.getByLabelText('Annotation 1 x')).toHaveProperty('value', '1')
    expect(view.getByLabelText('Annotation 1 y')).toHaveProperty('value', '2')
    expect(view.getByLabelText('Annotation 1 label')).toHaveProperty(
      'value',
      'Duplicate',
    )
    expect(view.getByLabelText('Annotation 2 x')).toHaveProperty('value', '3')
    expect(view.getByLabelText('Annotation 2 y')).toHaveProperty('value', '4')
    expect(view.getByLabelText('Annotation 2 label')).toHaveProperty(
      'value',
      'Duplicate',
    )
    fireEvent.click(view.getByRole('button', { name: 'Remove annotation 1' }))
    expect(view.getByLabelText('Annotation 1 x')).toHaveProperty('value', '3')
    expect(view.getByLabelText('Annotation 1 y')).toHaveProperty('value', '4')
    expect(view.getByLabelText('Annotation 1 label')).toHaveProperty(
      'value',
      'Duplicate',
    )
    expect(view.queryByLabelText('Annotation 2 x')).toBeNull()
    expect(view.queryByLabelText('Annotation 2 y')).toBeNull()
    expect(view.queryByLabelText('Annotation 2 label')).toBeNull()

    rerender(
      configurator({
        ...initial,
        display: {
          ...initial.display,
          annotations: [
            { x: 8, y: 9, label: 'Replacement duplicate' },
            { x: 8, y: 9, label: 'Replacement duplicate' },
          ],
        },
      }),
    )

    expect(view.getByLabelText('Annotation 1 x')).toHaveProperty('value', '8')
    expect(view.getByLabelText('Annotation 1 y')).toHaveProperty('value', '9')
    expect(view.getByLabelText('Annotation 1 label')).toHaveProperty(
      'value',
      'Replacement duplicate',
    )
    expect(view.getByLabelText('Annotation 2 x')).toHaveProperty('value', '8')
    expect(view.getByLabelText('Annotation 2 y')).toHaveProperty('value', '9')
    expect(view.getByLabelText('Annotation 2 label')).toHaveProperty(
      'value',
      'Replacement duplicate',
    )
    expect(initial.display.annotations).toEqual([
      { x: 1, y: 2, label: 'Duplicate' },
      { x: 1, y: 2, label: 'Duplicate' },
    ])
  })
})
