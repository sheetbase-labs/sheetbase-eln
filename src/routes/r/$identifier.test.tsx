import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'

import * as objectResolver from '#/lib/object-resolver'

import { Route } from './$identifier'

interface RouterDouble {
  identifier: string
  resolve: Mock<typeof objectResolver.resolveObjectByIdentifier>
}

const hoisted: RouterDouble = vi.hoisted(() => ({
  identifier: 'SMP-1',
  resolve: vi.fn<typeof objectResolver.resolveObjectByIdentifier>(),
}))

const Resolve = Route.options.component

if (!Resolve) throw new Error('the resolve route has no component')

const targets = [
  '/samples/$sampleId',
  '/instruments/$instrumentId',
  '/datasets/$datasetId',
  '/projects/$projectId',
  '/plates',
  '/search',
]

function renderRoute() {
  const root = createRootRoute()

  const resolveRoute = createRoute({
    getParentRoute: () => root,
    path: '/r/$identifier',
    component: Resolve,
  })

  const routes = targets.map((path) =>
    createRoute({
      getParentRoute: () => root,
      path,
      component: () => null,
    }),
  )

  const router = createRouter({
    routeTree: root.addChildren([resolveRoute, ...routes]),
    history: createMemoryHistory({
      initialEntries: [`/r/${hoisted.identifier}`],
    }),
  })

  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )

  return router
}

beforeEach(() => {
  vi.spyOn(objectResolver, 'resolveObjectByIdentifier').mockImplementation(
    hoisted.resolve,
  )
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

describe('/r/<identifier>', () => {
  it.each([
    [
      'a sample',
      {
        source: 'record' as const,
        id: 's-1',
        kind: 'sample',
        identifier: 'SMP-1',
        title: 'Sample',
      },
      '/samples/s-1',
    ],
    [
      'an instrument',
      {
        source: 'registry' as const,
        id: 'i-1',
        kind: 'instrument',
        identifier: 'INS-1',
        title: 'Instrument',
      },
      '/instruments/i-1',
    ],
    [
      'a dataset',
      {
        source: 'registry' as const,
        id: 'd-1',
        kind: 'dataset',
        identifier: 'DS-1',
        title: 'Dataset',
      },
      '/datasets/d-1',
    ],
    [
      'a project',
      {
        source: 'registry' as const,
        id: 'p-1',
        kind: 'project',
        identifier: 'PRJ-1',
        title: 'Project',
      },
      '/projects/p-1',
    ],
  ])('continues to the page that owns %s', async (_name, object, path) => {
    hoisted.resolve.mockResolvedValue(object)
    const router = renderRoute()
    await waitFor(() => expect(router.state.location.pathname).toBe(path))
  })

  it('opens the plate itself, not only the plates list', async () => {
    hoisted.resolve.mockResolvedValue({
      source: 'registry',
      id: 'pl-1',
      kind: 'plate_run',
      identifier: 'PLR-0001',
      title: 'Plate',
    })
    const router = renderRoute()
    await waitFor(() => expect(router.state.location.pathname).toBe('/plates'))
    expect(router.state.location.search).toEqual({ run: 'pl-1' })
  })

  it('says nothing matched, and offers search, rather than redirecting', async () => {
    hoisted.resolve.mockResolvedValue(null)
    const router = renderRoute()
    expect(await screen.findByText('Nothing matches this code')).toBeTruthy()
    expect(screen.getByText('Search the workspace')).toBeTruthy()
    expect(router.state.location.pathname).toBe('/r/SMP-1')
  })

  it('says the lookup failed, with a retry, when it errors', async () => {
    hoisted.resolve.mockRejectedValue(new Error('down'))
    renderRoute()
    expect(await screen.findByText('Couldn’t look up this code')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
  })
})
