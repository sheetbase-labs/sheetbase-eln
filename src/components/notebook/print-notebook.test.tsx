import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { NotebookPrintStyles } from './print-notebook'

afterEach(() => cleanup())

describe('NotebookPrintStyles', () => {
  it('hides chrome on paper and keeps a block from splitting across pages', () => {
    const { container } = render(<NotebookPrintStyles />)
    const css = container.querySelector('style')?.textContent ?? ''
    expect(css).toContain('@media print')

    expect(css).toContain('[data-slot="inspector"]')
    expect(css).toContain('[data-print-hide]')
    expect(css).toContain('break-inside: avoid')
  })
})
