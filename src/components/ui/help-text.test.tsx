import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { HelpText } from './help-text'

afterEach(() => cleanup())

describe('HelpText', () => {
  it('shows only the short line and a focusable more-detail button', () => {
    render(
      <p>
        <HelpText>
          Say what it should do in plain English. The assistant drafts the
          inputs, steps and output for you to check before anything is saved.
        </HelpText>
      </p>,
    )
    expect(screen.getByText(/Say what it should do/)).toBeTruthy()
    expect(screen.queryByText(/The assistant drafts/)).toBeNull()
    expect(screen.getByRole('button', { name: 'More detail' }).tagName).toBe(
      'BUTTON',
    )
  })

  it('has no button when the text is short', () => {
    render(<HelpText>Pick one.</HelpText>)
    expect(screen.queryByRole('button')).toBeNull()
  })
})
