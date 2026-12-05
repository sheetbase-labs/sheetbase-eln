import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { Route } from './models'
import { Toaster } from '#/components/ui/sonner'
import { modelsQueryKeys } from '#/components/models/models-data'
import type { ModelRow } from '#/components/models/models-data'
import { workspaceMemberQueryKeys } from '#/components/projects/project-data'
import { DataClientError } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import { WorkspaceNavigationContext } from '#/components/workspace/workspace-navigation'
import type { WorkspaceNavigation } from '#/components/workspace/workspace-navigation'

const ctx = {
  value: {
    user: { id: 'user-1', name: 'Gareth P.', email: 'g@test.invalid' },
    workspace: { id: 'ws-1', slug: 'dev', name: 'Dev', role: 'owner' },
  },
}

let rows: ModelRow[] = []

function model(overrides: Partial<ModelRow> = {}): ModelRow {
  return {
    kind: 'dataset',
    id: 'def-1',
    key: 'cell_bank',
    name: 'Cell bank',
    description: null,
    lifecycle: 'active',
    display_id: 'MDL-0012',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-02-01T00:00:00Z',
    created_by_user_id: null,
    versions: [],
    latestVersion: null,
    publishedVersion: null,
    fieldCount: 3,
    datasetCount: 1,
    ...overrides,
  }
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

beforeEach(() => {
  ctx.value.workspace.role = 'owner'
  rows = [model()]
})

const RoutePage = Route.options.component

if (!RoutePage) throw new Error('Models route component required')

// SAFETY: the route table always assigns this component; the check above rejects the unassigned case.
const Page = RoutePage as React.ComponentType

function renderRoute(
  workspace: WorkspaceNavigation | null = null,
  search: Record<string, string> = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })

  client.setQueryData(modelsQueryKeys.list, rows)
  client.setQueryData(workspaceMemberQueryKeys.identities, [])

  const root = createRootRoute()

  const models = createRoute({
    getParentRoute: () => root,
    path: '/models',
    component: () => (
      <WorkspaceNavigationContext value={workspace}>
        <Page />
      </WorkspaceNavigationContext>
    ),
    validateSearch: Route.options.validateSearch,
  })

  const modelPage = createRoute({
    getParentRoute: () => root,
    path: '/models/$modelId',
    component: () => null,
  })

  const datasetNew = createRoute({
    getParentRoute: () => root,
    path: '/datasets/new',
    component: () => null,
  })

  const query = new URLSearchParams(search).toString()

  const router = createRouter({
    routeTree: root.addChildren([models, modelPage, datasetNew]),
    history: createMemoryHistory({
      initialEntries: [query ? `/models?${query}` : '/models'],
    }),
    context: { auth: ctx.value, context: ctx.value },
  })

  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>,
  )

  return router
}

function createCalls() {
  return vi
    .mocked(notebookDataClient.rpc)
    .mock.calls.filter(([name]) => name === 'create_dataset_schema_definition')
}

async function fillCreateForm(
  user: ReturnType<typeof userEvent.setup>,
  input: { key: string; name: string },
) {
  await user.type(await screen.findByLabelText(/^Key/), input.key)
  await user.type(screen.getByLabelText(/^Name/), input.name)
  await user.click(screen.getByRole('button', { name: 'Create draft' }))
}

describe('models route create flow', () => {
  it('opens the model in the pane, beside on Alt-click, and leaves modified links native', async () => {
    const open = vi.fn()
    const router = renderRoute({ open })
    const link = await screen.findByRole('link', { name: 'Cell bank' })

    expect(fireEvent.click(link, { altKey: true })).toBe(false)
    expect(open).toHaveBeenCalledWith('/models/def-1', {
      beside: true,
      title: 'Cell bank',
    })

    for (const modifier of ['ctrlKey', 'metaKey', 'shiftKey']) {
      fireEvent.click(link, { [modifier]: true })
    }

    expect(open).toHaveBeenCalledTimes(1)
    expect(router.state.location.pathname).toBe('/models')
    expect(screen.queryByLabelText('Model details')).toBeNull()

    fireEvent.click(link)

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/models/def-1'),
    )
  })

  it('does not offer the control to a role the server would refuse, and says why', async () => {
    ctx.value.workspace.role = 'member'
    renderRoute()
    expect(screen.queryByRole('button', { name: 'New model' })).toBeNull()
    expect(
      await screen.findByText(
        'Your role can’t create models. Ask an admin or data steward.',
      ),
    ).toBeTruthy()
  })

  it('opens the dialog, then creates through the RPC and selects the new row', async () => {
    vi.spyOn(notebookDataClient, 'rpc').mockResolvedValue({
      schema_definition_id: 'def-new',
      schema_version_id: 'ver-new',
    })
    const user = userEvent.setup()
    const router = renderRoute(null, { create: 'true' })

    expect(
      await screen.findByRole('button', { name: 'Create draft' }),
    ).toBeTruthy()

    await fillCreateForm(user, {
      key: 'cell_bank_reading',
      name: 'Cell bank reading',
    })

    await waitFor(() => expect(createCalls()).toHaveLength(1))

    expect(z.record(z.string(), z.json()).parse(createCalls()[0]?.[1])).toEqual(
      {
        p_workspace_id: 'ws-1',
        p_key: 'cell_bank_reading',
        p_name: 'Cell bank reading',
        p_description: null,
        p_fields: [],
      },
    )
    expect(
      await screen.findByText('Model “Cell bank reading” created'),
    ).toBeTruthy()
    expect(
      await screen.findByText(
        'v1 is a draft. Add its fields, then publish it.',
      ),
    ).toBeTruthy()

    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({
        selected: 'def-new',
      }),
    )
    expect(router.state.location.search).not.toHaveProperty('tab')
  })

  it('reports the server’s refusal in the dialog instead of closing it', async () => {
    vi.spyOn(notebookDataClient, 'rpc').mockRejectedValue(
      new DataClientError(
        'SB071',
        'invalid Dataset Schema Definition metadata',
        400,
      ),
    )
    const user = userEvent.setup()
    const router = renderRoute(null, { create: 'true' })

    await fillCreateForm(user, { key: 'cell_bank', name: 'Cell bank' })

    expect(
      await screen.findByText('invalid Dataset Schema Definition metadata'),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Create draft' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/models')
  })
})

describe('models route detours (Phase 4)', () => {
  it('opens the create dialog when a page sends the person here to make a model', async () => {
    renderRoute(null, { create: 'true', returnTo: '/datasets/new' })
    expect(
      await screen.findByRole('button', { name: 'Create draft' }),
    ).toBeTruthy()
  })

  it('does not open the dialog for a role that cannot create', () => {
    ctx.value.workspace.role = 'member'
    renderRoute(null, { create: 'true' })
    expect(screen.queryByRole('button', { name: 'Create draft' })).toBeNull()
  })

  it('offers the way back after creating, carrying the new model', async () => {
    vi.spyOn(notebookDataClient, 'rpc').mockResolvedValue({
      schema_definition_id: 'def-new',
      schema_version_id: 'ver-new',
    })
    const user = userEvent.setup()

    const router = renderRoute(null, {
      create: 'true',
      returnTo: '/datasets/new',
    })

    await waitFor(() =>
      expect(router.state.location.search).toMatchObject({
        create: true,
        returnTo: '/datasets/new',
      }),
    )

    await fillCreateForm(user, { key: 'reading', name: 'Reading' })

    const actions = await screen.findAllByRole('button', {
      name: 'Back to what you were doing',
    })

    fireEvent.click(actions.at(-1)!)

    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/datasets/new'),
    )
    expect(router.state.location.search).toMatchObject({ model: 'def-new' })
  })
})
