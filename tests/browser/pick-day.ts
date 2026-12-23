import type { Locator, Page } from 'playwright/test'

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

/**
 * Picks a day (YYYY-MM-DD) in a shared DateField: opens its calendar, pages to
 * the month and clicks the day.
 */
export async function pickDay(
  page: Page,
  trigger: Locator,
  day: string,
): Promise<void> {
  const [year, month] = day.split('-').map(Number)
  const caption = `${MONTHS[month - 1]} ${year}`

  await trigger.click()
  const calendar = page.locator('[data-slot="calendar"]')

  // The popover can still be settling inside a dialog, so click without
  // waiting for it to stop moving.
  await calendar.waitFor()

  for (let step = 0; step < 36; step++) {
    const shown = (
      await calendar.locator('[role="status"]').first().innerText()
    ).trim()

    if (shown === caption) break

    const [shownMonth, shownYear] = shown.split(' ')
    const index = MONTHS.indexOf(shownMonth) + Number(shownYear) * 12
    const wanted = month - 1 + year * 12

    await calendar
      .getByRole('button', {
        name: index < wanted ? /next month/i : /previous month/i,
      })
      .dispatchEvent('click')
  }

  await calendar
    .locator(`[data-day="${day}"]:not([data-outside]) button`)
    .dispatchEvent('click')

  // The popover is still on its way out. A click that lands on the page
  // meanwhile only dismisses it and does nothing else, so the next step (Add
  // milestone, Save) was sometimes swallowed.
  await calendar.waitFor({ state: 'hidden' })
}
