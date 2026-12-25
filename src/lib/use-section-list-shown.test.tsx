import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router'
import { act, render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'

import { useSectionListShown } from './use-section-list-shown'

function Section() {
  return useSectionListShown() ? <p>The list</p> : <Outlet />
}

test('the list stays on screen until the record it opens is ready', async () => {
  let recordReady = () => {}

  const waiting = new Promise<void>((resolve) => {
    recordReady = resolve
  })

  const root = createRootRoute()

  const section = createRoute({
    getParentRoute: () => root,
    path: '/samples',
    component: Section,
  })

  const record = createRoute({
    getParentRoute: () => section,
    path: '$sampleId',
    beforeLoad: () => waiting,
    component: () => <p>The record</p>,
  })

  const router = createRouter({
    routeTree: root.addChildren([section.addChildren([record])]),
    history: createMemoryHistory({ initialEntries: ['/samples'] }),
  })

  render(<RouterProvider router={router} />)
  await screen.findByText('The list')

  act(() => {
    void router.navigate({
      to: '/samples/$sampleId',
      params: { sampleId: '1' },
    })
  })
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)))

  expect(router.state.location.pathname).toBe('/samples/1')
  expect(screen.queryByText('The list')).not.toBeNull()

  recordReady()
  await screen.findByText('The record')
  expect(screen.queryByText('The list')).toBeNull()
})
