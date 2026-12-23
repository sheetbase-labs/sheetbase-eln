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

  it('starts a local sheet by focusing and scrolling only its own form', async () => {
    // SAFETY: the page reads only the workspace id from its route context;

    vi.spyOn(Route, 'useRouteContext').mockReturnValue({
      context: { workspace: { id: 'w1' } },
    } as ReturnType<typeof Route.useRouteContext>)
    vi.spyOn(Route, 'useSearch').mockReturnValue({})
    const NewSheet = Route.options.component!

    const first = renderInRouter(
      <QueryClientProvider client={new QueryClient()}>
        <NewSheet />
      </QueryClientProvider>,
    )

    const second = renderInRouter(
      <QueryClientProvider client={new QueryClient()}>
        <NewSheet />
      </QueryClientProvider>,
    )

    const firstName = await within(
      first.container,
    ).findByRole<HTMLInputElement>('textbox', {
      name: 'Name',
    })

    const secondName = await within(second.container).findByRole('textbox', {
      name: 'Name',
    })

    const firstScroll = vi.fn()
    const secondScroll = vi.fn()
    firstName.closest('div')!.scrollIntoView = firstScroll
    secondName.closest('div')!.scrollIntoView = secondScroll
    fireEvent.change(firstName, { target: { value: 'Keep this draft' } })
    fireEvent.click(
      within(second.container).getByRole('button', { name: /Paste a table/ }),
    )
    expect(document.activeElement).toBe(secondName)
    expect(secondScroll).toHaveBeenCalledTimes(1)
    expect(firstScroll).not.toHaveBeenCalled()
    expect(firstName.value).toBe('Keep this draft')
    expect(
      within(second.container).getByRole('button', {
        name: 'Create sheet and paste',
      }),
    ).toBeTruthy()
    expect(
      within(first.container).getByRole('button', {
        name: 'Create blank sheet',
      }),
    ).toBeTruthy()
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
