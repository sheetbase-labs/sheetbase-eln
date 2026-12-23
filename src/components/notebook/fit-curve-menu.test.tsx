import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import type { createAnalysisDefinition } from '#/lib/analysis-definitions-data'

import type { ChartColumn, ChartSpec } from '#/lib/chart-spec'
import { chartSpecForColumns } from '#/lib/chart-sheet-source'
import type { NotebookBlock } from '#/lib/notebook-data'
import { curveFitDefinition } from '#/lib/curve-fit-definition'
import { FitCurveMenu } from './fit-curve-menu'

const SHEET_ID = '11111111-1111-4111-8111-111111111111'
const X = '22222222-2222-4222-8222-222222222222'
const Y = '33333333-3333-4333-8333-333333333333'

const columns: ChartColumn[] = [
  { id: X, label: 'Concentration', logicalType: 'decimal' },
  { id: Y, label: 'Rate', logicalType: 'decimal' },
]

const spec: ChartSpec = {
  ...chartSpecForColumns(SHEET_ID, 'scatter', columns),
  datasets: [{ datasetId: SHEET_ID, sourceKind: 'sheet' }],
}

afterEach(cleanup)

describe('curveFitDefinition', () => {
  it('reads the same sheet, x and y the chart plots', () => {
    expect(curveFitDefinition(spec, 'michaelis_menten')).toMatchObject({
      kind: 'curve',
      model: 'michaelis_menten',
      datasets: [{ datasetId: SHEET_ID, sourceKind: 'sheet' }],
      dose: { fieldId: X },
      response: { fieldId: Y },
      group: null,
    })
  })

  it('fits one curve per series', () => {
    const series = { fieldId: '44444444-4444-4444-8444-444444444444' }

    expect(
      curveFitDefinition(
        { ...spec, fields: { ...spec.fields, series } },
        'exp_decay',
      )?.group,
    ).toEqual(series)
  })

  it('has nothing to fit without both axes', () => {
    expect(
      curveFitDefinition(
        { ...spec, fields: { ...spec.fields, x: null } },
        '4pl',
      ),
    ).toBeNull()
  })
})

describe('FitCurveMenu', () => {
  type Save = typeof createAnalysisDefinition

  type Inserted = [string, NotebookBlock['payload'] | undefined]

  function setup() {
    const saved: Array<Parameters<Save>> = []
    const inserted: Inserted[] = []

    const save: Save = (client, input, workspaceId, userId) => {
      saved.push([client, input, workspaceId, userId])

      return Promise.resolve({
        id: 'def-1',
        workspace_id: workspaceId,
        owner_user_id: userId,
        name: input.name,
        version: 1,
        definition: input.definition,
        source_revisions: input.source_revisions,
        created_at: '',
        updated_at: '',
      })
    }

    return { saved, inserted, save }
  }

  async function mount(rig: ReturnType<typeof setup>) {
    const router = createRouter({
      routeTree: createRootRoute({
        beforeLoad: () => ({
          auth: { workspace: { id: 'ws-1' }, user: { id: 'user-1' } },
        }),
        component: () => (
          <FitCurveMenu
            spec={spec}
            title="Titre curve"
            sources={[]}
            save={rig.save}
            onInsertBelow={(type, payload) =>
              rig.inserted.push([type, payload])
            }
          />
        ),
      }),
      history: createMemoryHistory({ initialEntries: ['/'] }),
    })

    await router.load()
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    )
  }

  it('saves a curve analysis and adds it below as an analysis block', async () => {
    const rig = setup()
    const user = userEvent.setup()
    await mount(rig)

    await user.click(
      await screen.findByRole('button', { name: 'Fit a curve to this chart' }),
    )
    await user.click(
      await screen.findByRole('menuitem', { name: 'Michaelis–Menten' }),
    )

    await waitFor(() =>
      expect(rig.inserted).toEqual([
        [
          'analysis',
          {
            definitionId: 'def-1',
            title: 'Titre curve Michaelis Menten fit',
            definitionSnapshot: expect.objectContaining({
              kind: 'curve',
              model: 'michaelis_menten',
            }),
          },
        ],
      ]),
    )

    const [, input, workspaceId, userId] = rig.saved[0]

    expect(input.definition).toMatchObject({
      kind: 'curve',
      model: 'michaelis_menten',
    })
    expect([workspaceId, userId]).toEqual(['ws-1', 'user-1'])
  })

  it('offers every model', async () => {
    const user = userEvent.setup()
    await mount(setup())

    await user.click(
      await screen.findByRole('button', { name: 'Fit a curve to this chart' }),
    )

    const names = (await screen.findAllByRole('menuitem')).map(
      (item) => item.textContent,
    )

    expect(names).toEqual([
      '4PL',
      '5PL',
      'Michaelis–Menten',
      'Exponential decay',
      'Exponential growth',
    ])
  })
})
