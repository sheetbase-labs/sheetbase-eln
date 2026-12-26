import { createElement } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import * as pipelinesData from '#/components/pipelines/pipelines-data'
import type { PipelineListRow } from '#/components/pipelines/pipelines-data'

import { Route } from './pipelines'

const routeComponent = z.custom<NonNullable<typeof Route.options.component>>(
  (value) => z.function().safeParse(value).success,
)

const List = routeComponent.parse(Route.options.component)

interface ListState {
  rows: PipelineListRow[]
  isError: boolean
  tab: string | undefined
  refetch: ReturnType<typeof vi.fn>
}

const state = vi.hoisted(() => {
  const held: ListState = {
    rows: [],
    isError: false,
    tab: undefined,
    refetch: vi.fn(),
  }

  return held
})

for (const prop of ['offsetHeight', 'clientHeight'] as const) {
  Object.defineProperty(HTMLElement.prototype, prop, {
    configurable: true,
    get: () => 600,
  })
}

const listQuery = () =>
  z.custom<ReturnType<typeof pipelinesData.usePipelineRows>>().parse({
    data: state.isError ? undefined : state.rows,
    isLoading: false,
    isError: state.isError,
    error: state.isError ? new Error('network') : null,
    refetch: state.refetch,
  })

beforeEach(() => {
  vi.spyOn(pipelinesData, 'usePipelineRows').mockImplementation(listQuery)
})

afterEach(() => {
  cleanup()
  state.rows = []
  state.isError = false
  state.tab = undefined
  state.refetch.mockReset()
  vi.restoreAllMocks()
})

async function renderList() {
  const root = createRootRoute()

  const auth = {
    user: { id: 'u-1', name: 'Scientist', email: 'scientist@example.test' },
    workspace: { id: 'ws-1', slug: 'lab', name: 'Lab', role: 'admin' },
    workspaces: [],
    timeZone: 'UTC',
    collaborationEnabled: false,
  }

  const route = createRoute({
    getParentRoute: () => root,
    path: '/pipelines',
    validateSearch: Route.options.validateSearch,
    beforeLoad: () => ({ context: auth }),
    component: List,
  })

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({
      initialEntries: [
        state.tab ? `/pipelines?tab=${state.tab}` : '/pipelines',
      ],
    }),
    context: { auth },
  })

  await router.load()

  render(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      createElement(RouterProvider, { router }),
    ),
  )
}

function row(status: 'failed' | 'waiting' | 'succeeded'): PipelineListRow {
  return {
    id: 'def-1',
    workspace_id: 'ws-1',
    key: 'glucose_trend',
    name: 'Glucose trend',
    description: null,
    lifecycle: 'active',
    revision: 1,
    created_at: '2026-10-10T09:00:00Z',
    updated_at: '2026-10-10T09:00:00Z',
    created_by_user_id: 'u-9',
    updated_by_user_id: null,
    versions: [],
    current: undefined,
    draft: undefined,
    runCount: 1,
    lastRun: {
      id: 'run-1',
      workspace_id: 'ws-1',
      definition_version_id: 'defv-1',
      trigger_kind: 'manual',
      status,
      attempt: 1,
      retry_of_run_id: null,
      trigger_occurrence_id: null,
      schedule_id: null,
      input_digest: null,
      parameters: {},
      input_versions: {},
      result: {},
      error_code: null,
      error_message: null,
      started_at: '2026-10-10T09:00:00Z',
      finished_at: null,
      actor_user_id: null,
      actor_credential_id: null,
      created_at: '2026-10-10T09:00:00Z',
    },
    recentRuns: [],
  }
}

describe('Pipelines list states', () => {
  it('shows a failed read with a retry, not an empty workspace', async () => {
    state.isError = true
    await renderList()
    expect(screen.getByText('Couldn’t load pipelines')).toBeTruthy()
    expect(screen.queryByText(/No pipelines (in|yet)/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(state.refetch).toHaveBeenCalled()
  })

  it('offers New pipeline from the empty workspace', async () => {
    await renderList()
    expect(screen.getByText(/No pipelines yet/)).toBeTruthy()

    expect(screen.getAllByRole('button', { name: /New pipeline/ }).length).toBe(
      1,
    )
  })

  it('suggests the key from the name until the key is typed by hand', async () => {
    await renderList()
    fireEvent.click(screen.getAllByRole('button', { name: /New pipeline/ })[0])
    const name = await screen.findByLabelText(/^Name/)

    fireEvent.click(screen.getByRole('button', { name: 'More settings' }))

    const key = await screen.findByLabelText<HTMLInputElement>(
      /^Short name for the API/,
    )

    fireEvent.change(name, { target: { value: 'Viability summary' } })
    expect(key.value).toBe('viability_summary')

    fireEvent.change(key, { target: { value: 'my_key' } })
    fireEvent.change(name, { target: { value: 'Something else' } })
    expect(key.value).toBe('my_key')
  })

  it('counts a waiting run under Needs attention', async () => {
    state.rows = [row('waiting')]
    state.tab = 'needsattention'
    await renderList()

    expect(
      screen.getByRole('link', { name: /Needs attention\s*1/ }),
    ).toBeTruthy()
    expect(screen.queryByText(/hidden by filter/)).toBeNull()
  })

  it('does not count a succeeded run under Needs attention', async () => {
    state.rows = [row('succeeded')]
    state.tab = 'needsattention'
    await renderList()
    expect(
      screen.getByRole('link', { name: /Needs attention\s*0/ }),
    ).toBeTruthy()
  })
})
