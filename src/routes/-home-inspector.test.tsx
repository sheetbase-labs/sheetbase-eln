import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { HomeInspectorToday } from './-home-parts'

afterEach(cleanup)

const quiet = {
  todayBookings: [],
  timeZone: 'UTC',
  bookingsLoading: false,
  bookingsFailed: false,
  onRetryBookings: () => undefined,
  datasetIssues: [],
  materials: [],
  attentionLoading: false,
  attentionFailed: false,
  onRetryAttention: () => undefined,
  activity: [],
  activityLoading: false,
  activityFailed: false,
  onRetryActivity: () => undefined,
  userId: 'user-1',
}

async function show(props: Partial<typeof quiet>) {
  const root = createRootRoute({
    component: () => <HomeInspectorToday {...quiet} {...props} />,
  })

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })

  render(<RouterProvider router={router} />)
  await screen.findAllByText('Today')
}

describe('Home inspector sections', () => {
  it('says nothing is there only once the read has answered', async () => {
    await show({
      bookingsLoading: true,
      attentionLoading: true,
      activityLoading: true,
    })

    expect(screen.queryByText('Nothing from your teammates lately.')).toBeNull()
    expect(screen.queryByText('Nothing needs attention right now.')).toBeNull()
    expect(screen.queryByText('Nothing scheduled today.')).toBeNull()
  })

  it('names what an empty activity list means once loaded', async () => {
    await show({})

    expect(
      screen.getByText(/Nothing from your teammates lately\./),
    ).toBeTruthy()
    expect(screen.getByText(/Nothing needs attention right now\./)).toBeTruthy()
    expect(screen.queryByText('Recent activity')).toBeNull()
    expect(screen.queryByText('No activity recorded yet.')).toBeNull()
  })
})
