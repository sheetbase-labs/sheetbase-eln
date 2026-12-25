import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { DueChip } from './due-chip'

const now = new Date('2026-12-11T09:00:00Z')

describe('DueChip', () => {
  it('uses words only for what is late, due today or due tomorrow', () => {
    const { rerender } = render(<DueChip due="2026-12-09" now={now} />)
    expect(screen.getByText(/late|overdue/i)).toBeTruthy()

    rerender(<DueChip due="2026-12-11" now={now} />)
    expect(screen.getByText(/today/i)).toBeTruthy()

    rerender(<DueChip due="2026-12-12" now={now} />)
    expect(screen.getByText(/tomorrow/i)).toBeTruthy()
  })

  it('reads as a date from two days out, like every other date in the list', () => {
    render(<DueChip due="2026-12-15" now={now} />)
    expect(screen.getByText('15 Dec 2026')).toBeTruthy()
    expect(screen.queryByText(/in 4 days/i)).toBeNull()
  })
})
