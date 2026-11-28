import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ReviewNextStepPanel } from './review-next-step'

afterEach(() => cleanup())

const step = { headline: 'Waiting for your decision', detail: 'Approve it.' }

describe('ReviewNextStepPanel', () => {
  it('states what happens next', () => {
    render(<ReviewNextStepPanel step={step} />)
    expect(screen.getByText('Waiting for your decision')).toBeTruthy()
    expect(screen.getByText('Approve it.')).toBeTruthy()
  })

  it('offers no link to another review and reads no inbox', () => {
    const transport = vi.fn<typeof fetch>()
    vi.stubGlobal('fetch', transport)
    render(<ReviewNextStepPanel step={step} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByText(/Next review/)).toBeNull()
    expect(transport).not.toHaveBeenCalled()
  })

  it('runs the supplied next action', async () => {
    const onClick = vi.fn()

    render(
      <ReviewNextStepPanel
        step={step}
        action={{ label: 'Sign now', onClick }}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Sign now' }))
    expect(onClick).toHaveBeenCalledOnce()
  })
})
