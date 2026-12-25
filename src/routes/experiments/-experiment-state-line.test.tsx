import { render, screen } from '@testing-library/react'
import {
  RouterContextProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router'
import { describe, expect, it } from 'vitest'

import { ExperimentStateLine } from './-experiment-header'

type LineProps = React.ComponentProps<typeof ExperimentStateLine>

const router = createRouter({
  routeTree: createRootRoute(),
  history: createMemoryHistory(),
})

const line = (props: Partial<LineProps> = {}) => (
  <RouterContextProvider router={router}>
    <ExperimentStateLine
      reviewing={false}
      inReview
      isAuthor={false}
      submission={{ submitted_at: '2026-11-26T10:02:00Z' }}
      submitterName="Priya S."
      isSubmitter={false}
      revisionId="rev-1"
      waitingNames={['Gareth P.']}
      {...props}
    />
  </RouterContextProvider>
)

describe('experiment review line', () => {
  it('tells whoever sent it in that they submitted it', () => {
    render(line({ isSubmitter: true }))
    expect(screen.getByText(/^You submitted this version/)).toBeTruthy()
  })

  it('names the person who sent it in, also to the owner', () => {
    render(line({ isAuthor: true }))
    expect(screen.getByText(/^Priya S\. submitted this version/)).toBeTruthy()
    expect(screen.queryByText(/You submitted/)).toBeNull()
  })

  it('still explains the read-only notebook when the only reviewer is the viewer', () => {
    render(line({ isAuthor: true, isSubmitter: true, waitingNames: [] }))
    expect(screen.getByText('Waiting for review')).toBeTruthy()
    expect(screen.getByText(/^You submitted this version/)).toBeTruthy()
  })

  it('leaves the way in to the reviewer’s two buttons', () => {
    const { rerender } = render(line())
    expect(screen.getByRole('link', { name: 'Open the review' })).toBeTruthy()

    rerender(line({ reviewing: true }))
    expect(screen.getByText('Waiting for your review.')).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })
})
