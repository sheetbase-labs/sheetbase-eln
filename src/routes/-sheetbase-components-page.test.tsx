import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import { SheetbaseComponentsDemo } from './-sheetbase-components-page'
import { Route } from './sheetbase-components'

afterEach(() => {
  vi.unstubAllEnvs()
})

const redirectResponse = z.object({
  status: z.number(),
  options: z.object({ to: z.string().optional() }).optional(),
})

describe('/sheetbase-components route gate (COMP-05)', () => {
  it('does not redirect in dev/test', () => {
    // SAFETY: this route's beforeLoad is declared with no parameters, so the context it is handed is never read.
    expect(() => Route.options.beforeLoad?.({} as never)).not.toThrow()
  })

  it('redirects to / in production builds', () => {
    vi.stubEnv('PROD', true)

    try {
      // SAFETY: this route's beforeLoad is declared with no parameters, so the context it is handed is never read.
      Route.options.beforeLoad?.({} as never)
      throw new Error('expected beforeLoad to throw a redirect')
    } catch (err) {
      expect(err).toBeInstanceOf(Response)

      const res = redirectResponse.parse(err)

      expect(res.status).toBe(307)
      expect(res.options?.to).toBe('/')
    }
  })
})

describe('sheetbase components demo surface (COMP-05)', () => {
  it('renders the package grid inside the host-mapped scope', () => {
    document.documentElement.classList.remove('dark')

    render(<SheetbaseComponentsDemo />)

    const demo = screen.getByTestId('sheetbase-components-demo')
    const scope = demo.querySelector('.sheetbase-scope.spreadsheet')

    expect(scope).not.toBeNull()
    expect(scope?.getAttribute('data-theme')).toBe('light')
  })
})
