import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { FilterMenu } from './filter-menu'

afterEach(cleanup)

describe('FilterMenu', () => {
  it('keeps its full name when a phone shows only the icon', () => {
    render(
      <FilterMenu
        label="Updated"
        value="30d"
        phoneIcon="calendar"
        options={[{ value: '30d', label: 'Last 30 days' }]}
        onChange={() => {}}
      />,
    )

    expect(
      screen.getByRole('button', { name: 'Updated: Last 30 days' }),
    ).toBeTruthy()
  })

  it('offers one way to clear the filter, and it clears it', async () => {
    const onChange = vi.fn()

    render(
      <FilterMenu
        label="Updated"
        value="30d"
        anyLabel="any time"
        options={[{ value: '30d', label: 'Last 30 days' }]}
        onChange={onChange}
      />,
    )

    await userEvent.click(screen.getByRole('button'))
    expect(await screen.findAllByRole('menuitem')).toHaveLength(2)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Any time' }))
    expect(onChange).toHaveBeenCalledWith(undefined)
  })
})
