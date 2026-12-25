import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import type { ReactNode } from 'react'

import * as projectsData from '#/components/projects/project-data'
import { notebookDataClient } from '#/lib/notebook-data'

import { Route } from './new'

function renderInRouter(node: ReactNode) {
  const root = createRootRoute({ component: () => <>{node}</> })

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  return render(<RouterProvider router={router} />)
}

beforeEach(() => {
  vi.spyOn(projectsData, 'fetchProjectSummaries').mockResolvedValue([])
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

interface CreateContextSearch {
  project?: string
  experiment?: string
  returnTo?: string
}

// SAFETY: this route declares `validateSearch` as a function, not as a schema

const validate = Route.options.validateSearch as (
  search: CreateContextSearch,
) => CreateContextSearch

describe('/sheets/new search', () => {
  it('accepts the shared create-context params', () => {
    expect(
      validate({
        project: 'p-1',
        experiment: 'e-1',
        returnTo: '/projects/p-1',
      }),
    ).toEqual({ project: 'p-1', experiment: 'e-1', returnTo: '/projects/p-1' })
  })

  it('drops a returnTo that leaves the app and empty values', () => {
    expect(validate({ project: '', returnTo: '//evil.example' })).toEqual({})
  })

  it('makes the start part of the form and names its one button by it', async () => {
    // SAFETY: the page reads only the workspace id from its route context;
    vi.spyOn(Route, 'useRouteContext').mockReturnValue({
      context: { workspace: { id: 'w1' } },
    } as ReturnType<typeof Route.useRouteContext>)
    vi.spyOn(Route, 'useSearch').mockReturnValue({})
    vi.spyOn(notebookDataClient, 'list').mockResolvedValue([])
    const NewSheet = Route.options.component!

    const { container } = renderInRouter(
      <QueryClientProvider client={new QueryClient()}>
        <NewSheet />
      </QueryClientProvider>,
    )

    const page = within(container)

    const name = await page.findByRole<HTMLInputElement>('textbox', {
      name: 'Name',
    })

    fireEvent.change(name, { target: { value: 'Keep this draft' } })
    expect(
      page.getByRole('button', { name: 'Create blank sheet' }),
    ).toBeTruthy()
    expect(page.queryByText('Dataset')).toBeNull()

    fireEvent.click(page.getByRole('radio', { name: /Paste a table/ }))
    expect(
      page.getByRole('button', { name: 'Create sheet and paste' }),
    ).toBeTruthy()

    fireEvent.click(page.getByRole('radio', { name: /From a dataset/ }))
    expect(page.getByText('Dataset')).toBeTruthy()
    expect(
      page.getByRole('button', { name: 'Open dataset in a new sheet' }),
    ).toHaveProperty('disabled', true)
    expect(name.value).toBe('Keep this draft')
  })

  it('does not offer Create until the experiment it opened from has been read', async () => {
    // Creating earlier would leave the sheet out of that notebook, or make it
    // in one that is locked.
    let release: () => void = () => {}

    const gate = new Promise<void>((resolve) => {
      release = resolve
    })

    vi.spyOn(notebookDataClient, 'list').mockImplementation(async () => {
      await gate

      // SAFETY: the page reads only these columns of the experiment.
      return [
        {
          id: 'e-1',
          identifier: 'EXP-1',
          title: 'Run',
          project_id: 'p-1',
          locked_at: null,
        },
      ] as never
    })

    // SAFETY: the page reads only the workspace id from its route context;
    vi.spyOn(Route, 'useRouteContext').mockReturnValue({
      context: { workspace: { id: 'w1' } },
    } as ReturnType<typeof Route.useRouteContext>)
    vi.spyOn(Route, 'useSearch').mockReturnValue({
      experiment: 'e-1',
      project: 'p-1',
    })
    const NewSheet = Route.options.component!

    const page = renderInRouter(
      <QueryClientProvider client={new QueryClient()}>
        <NewSheet />
      </QueryClientProvider>,
    )

    const create = await within(page.container).findByRole('button', {
      name: 'Create blank sheet',
    })

    expect(create).toHaveProperty('disabled', true)
    release()
    await waitFor(() => expect(create).toHaveProperty('disabled', false))
  })
})
