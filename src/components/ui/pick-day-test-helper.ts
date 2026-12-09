import { screen } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** Picks a day (YYYY-MM-DD) in a shared DateField's calendar popover. */
export async function pickDayIn(
  user: UserEvent,
  trigger: HTMLElement,
  day: string,
): Promise<void> {
  const [year, month] = day.split('-').map(Number)
  const wanted = year * 12 + month - 1

  await user.click(trigger)

  for (let step = 0; step < 36; step++) {
    const caption =
      (await screen.findByRole('status', {}, { timeout: 5000 })).textContent ??
      ''
    const [name, shownYear] = caption.trim().split(' ')
    const shown = Number(shownYear) * 12 + MONTHS.indexOf(name)

    if (shown === wanted) break
    await user.click(
      screen.getByRole('button', {
        name: shown < wanted ? /next month/i : /previous month/i,
      }),
    )
  }

  const cell = document.querySelector(
    `[data-day="${day}"]:not([data-outside]) button`,
  )

  if (!(cell instanceof HTMLElement)) throw new Error(`No day ${day} to pick`)
  await user.click(cell)
}
