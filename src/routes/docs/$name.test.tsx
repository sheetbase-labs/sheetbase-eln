import { cleanup, render, screen } from '@testing-library/react'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Route } from './$name'

interface DocLoaderData {
  name: string
  html: string | null
  known: boolean
}

const mocks = vi.hoisted(() => {
  const loaderData = {
    // SAFETY: this is the shape the route's loader returns for a missing name, which is the state the first render shows.
    current: { name: '', html: null, known: false } as DocLoaderData,
  }

  return { loaderData }
})

const DocPage = Route.options.component

if (!DocPage) throw new Error('the docs route declares no component')

type DocLoader = (args: { params: { name: string } }) => Promise<DocLoaderData>

// SAFETY: the route declares `loader`, and its contract is the parameter and

const loader = Route.options.loader as DocLoader

function renderDoc(name: string) {
  const root = createRootRoute()

  const route = createRoute({
    getParentRoute: () => root,
    path: '/docs/$name',
    loader: () => mocks.loaderData.current,
    component: DocPage,
  })

  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: [`/docs/${name}`] }),
  })

  render(<RouterProvider router={router} />)
}

afterEach(cleanup)

describe('docs/$name', () => {
  it('an unknown name is a missing document, not a thrown error', async () => {
    const result = await loader({ params: { name: 'nope' } })
    expect(result).toEqual({ name: 'nope', html: null, known: false })
  })

  it('resolves every named document to its file in the docs tree', async () => {
    for (const name of [
      'deployment',
      'recovery',
      'security',
      'performance',
      'observability',
      'administration',
    ]) {
      const result = await loader({ params: { name } })
      expect(result.known).toBe(true)
      expect(result.html).toBeTruthy()
    }
  })

  it('renders a stated message for an unknown name', async () => {
    mocks.loaderData.current = { name: 'nope', html: null, known: false }
    renderDoc('nope')
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(
      'Document not found',
    )
    expect(screen.getByText(/There’s no document named “nope”/)).toBeTruthy()
  })

  it('keeps the deployment message for a known name with no file', async () => {
    mocks.loaderData.current = { name: 'security', html: null, known: true }
    renderDoc('security')
    expect((await screen.findByRole('heading', { level: 1 })).textContent).toBe(
      'Security',
    )
    expect(
      screen.getByText(/This document isn’t available in the current/),
    ).toBeTruthy()
  })
})
