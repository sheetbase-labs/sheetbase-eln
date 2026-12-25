import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { FitEquation } from './fit-equation'

afterEach(cleanup)

/** The maths on screen, beside the full text that a screen reader gets. */
function drawn(equation: string) {
  const maths = screen.getByText(equation).nextElementSibling

  if (!maths) throw new Error('The equation is not drawn')

  return maths
}

describe('FitEquation', () => {
  it('stacks the fraction, raises the power and rounds to four figures', () => {
    const equation =
      'y = 0.0412345 + (2.41876 - 0.0412345) / (1 + (x / 38.2716)^-1.0234)'

    render(<FitEquation equation={equation} />)
    const maths = drawn(equation)

    expect(maths.querySelector('sup')?.textContent).toBe('−1.023')
    expect(maths.textContent).toContain('2.419 − 0.04123')
    expect(maths.textContent).not.toContain('2.41876')
  })

  it('leaves a straight line on one line', () => {
    const equation = 'y = 1.2034512 + 0.0451233x'

    render(<FitEquation equation={equation} />)

    expect(drawn(equation).textContent).toBe('y = 1.203 + 0.04512x')
  })
})
