import { vi, describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'

import { ThemeProvider, useTheme } from './theme-provider'

function Probe() {
  const { theme } = useTheme()

  return (
    <div>
      <span data-testid="theme">{theme}</span>
    </div>
  )
}

describe('ThemeProvider', () => {
  it('provides a default system theme', () => {
    render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    )
    expect(screen.getByTestId('theme').textContent).toBe('system')
  })

  it('throws when useTheme is used without a provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => render(<Probe />)).toThrow(
      'useTheme must be used within ThemeProvider',
    )
    spy.mockRestore()
  })
})
