import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { Stepper } from './stepper'

const STEPS = ['Upload', 'Map columns', 'Review and import']

afterEach(cleanup)

describe('Stepper', () => {
  it('renders the shipped contract: a list named "Steps", one item per step, aria-current on the current one', () => {
    render(<Stepper steps={STEPS} current={2} />)

    const list = screen.getByRole('list', { name: 'Steps' })
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(STEPS.length)
    expect(items.map((item) => item.textContent)).toEqual([
      'Upload',
      '2Map columns',
      '3Review and import',
    ])
    expect(items[1].getAttribute('aria-current')).toBe('step')
    expect(items[0].hasAttribute('aria-current')).toBe(false)
    expect(items[2].hasAttribute('aria-current')).toBe(false)
    expect(list).toBeTruthy()
  })

  it('names the list from the label prop when a surface needs a different one', () => {
    render(<Stepper steps={STEPS} current={1} label="Import progress" />)

    expect(screen.getByRole('list', { name: 'Import progress' })).toBeTruthy()
  })

  it('marks the steps behind the current one as done and the current one as now', () => {
    render(<Stepper steps={STEPS} current={2} />)
    const items = screen.getAllByRole('listitem')

    expect(items[0].textContent).toBe('Upload')
    expect(items[1].textContent).toBe('2Map columns')
    expect(items[2].textContent).toBe('3Review and import')
  })

  it('marks the current step as failed with the reserved marker, and only that step', () => {
    render(<Stepper steps={STEPS} current={2} failed />)
    const items = screen.getAllByRole('listitem')

    expect(items[1].textContent).toBe('!Map columns')
    expect(screen.getAllByText('!')).toHaveLength(1)

    expect(items[1].getAttribute('aria-current')).toBe('step')
  })
})
