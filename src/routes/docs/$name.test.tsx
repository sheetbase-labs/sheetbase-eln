import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Route } from './$name'

interface DocLoaderData {
  name: string
  html: string | null
  known: boolean
}

interface RouteOptions {
  component?: React.ComponentType
  loader?: unknown
}

interface RedirectOptions {
  to: string
}

const mocks = vi.hoisted(() => {
  const loaderData = {
    // SAFETY: this is the shape the route's loader returns for a missing name, which is the state the first render shows.
    current: { name: '', html: null, known: false } as DocLoaderData,
  }

  return { loaderData }
})

// oxlint-disable-next-line anti-slop/no-module-mocking -- The file-route factory binds to the generated route tree at import time; this suite reads the route's own options and renders its component with the loader data a router would supply, which is the whole subject of these assertions.
vi.mock('@tanstack/react-router', () => ({
  useSearch: () => ({}),
  createFileRoute: () => (options: RouteOptions) => ({
    options,
    useLoaderData: () => mocks.loaderData.current,
  }),
  Link: ({ children }: { children?: React.ReactNode }) => (
    <a href="/settings">{children}</a>
  ),
  redirect: (options: RedirectOptions) => options,
}))

// SAFETY: the route declares `component` in its options, so this is the screen

const DocPage = Route.options.component as React.ComponentType

type DocLoader = (args: { params: { name: string } }) => Promise<DocLoaderData>

// SAFETY: the route declares `loader`, and its contract is the parameter and

const loader = Route.options.loader as DocLoader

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

  it('renders a stated message for an unknown name', () => {
    mocks.loaderData.current = { name: 'nope', html: null, known: false }
    render(<DocPage />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Document not found',
    )
    expect(screen.getByText(/There’s no document named “nope”/)).toBeTruthy()
  })

  it('keeps the deployment message for a known name with no file', () => {
    mocks.loaderData.current = { name: 'security', html: null, known: true }
    render(<DocPage />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'Security',
    )
    expect(
      screen.getByText(/This document isn’t available in the current/),
    ).toBeTruthy()
  })
})
