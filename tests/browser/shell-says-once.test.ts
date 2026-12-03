/**
 * Lists and shell that say each thing once: Settings › AI leads to the agent
 * proposals (the Agents button is gone from Pipelines), the Inbox, Search and
 * Schedule lose what the page already says, and the shell has one help button,
 * one word for seen, a role written out and no duplicate Help or Settings.
 * The AI's own entry points are walked in assistant-conversations.test.ts.
 */
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { signInAsDesignUser } from '../visual/sign-in'
import { open } from './journeys/helpers'

test.setTimeout(180_000)
test.use({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })

const USER_ID = '00000000-0000-4000-8000-000000000310'

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, USER_ID)
})

/** Home may open the first-visit lab setup over itself; set it aside. */
async function openHome(page: Page) {
  await open(page, '/')
  // It appears once the page's reads land, so give it time to, and carry on
  // when it never does.
  const dialog = page.getByRole('dialog')
  const showed = await dialog
    .waitFor({ state: 'visible', timeout: 20_000 })
    .then(() => true)
    .catch(() => false)

  if (showed) {
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  }
}

test('Pipelines has no Agents button; proposals and policies are reached from Settings › AI', async ({
  page,
}) => {
  await open(page, '/pipelines')
  await expect(
    page
      .getByRole('link', { name: 'New pipeline' })
      .or(page.getByRole('button', { name: 'New pipeline' }))
      .first(),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Agents', exact: true }),
  ).toHaveCount(0)

  await open(page, '/settings/workspace/ai')
  const link = page.getByTestId('settings-ai-agents-link')
  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(/\/pipelines\/agents/)
})

test('Inbox says nothing twice: no subtitle, no sort hint, no empty type chips', async ({
  page,
}) => {
  await open(page, '/inbox')
  await expect(page.getByRole('tab', { name: /^Needs action/ })).toBeVisible()
  await expect(
    page.getByText('Everything waiting on you, across projects'),
  ).toHaveCount(0)
  await expect(page.getByText(/Sorted by due date/)).toHaveCount(0)

  // Every chip offered has something behind it: its count is not 0. The
  // counts arrive after the rows, so wait until none still reads as unknown.
  const chips = page.getByRole('toolbar', { name: 'Filter by type' })
  await expect(chips).not.toContainText('—')
  const labels = await chips.getByRole('button').allInnerTexts()
  expect(labels.length).toBeGreaterThan(1)
  for (const label of labels.slice(1)) {
    expect(label.trim(), label).not.toMatch(/\s0$/)
  }
})

test('Search: saved searches sit beside Add filter, with no header band of their own', async ({
  page,
}) => {
  await open(page, '/search')
  const filters = page.getByRole('group', { name: 'Filters' })
  await expect(
    filters.getByRole('button', { name: 'Add filter' }),
  ).toBeVisible()
  await expect(
    filters.getByRole('button', { name: 'Saved searches' }),
  ).toBeVisible()

  // Typing a query still shows results with the same controls, once.
  await page.getByRole('searchbox').fill('EXP')
  await page.getByRole('searchbox').press('Enter')
  await expect(page).toHaveURL(/q=EXP/)
  await expect(
    page.getByRole('button', { name: 'Saved searches' }),
  ).toHaveCount(1)
})

test('Schedule: no Reviews due section; reviews live in the Inbox', async ({
  page,
}) => {
  await open(page, '/schedule')
  await expect(
    page
      .getByRole('heading', { name: 'Schedule' })
      .or(page.getByText(/Week of/))
      .first(),
  ).toBeVisible()
  await expect(page.getByText('Reviews due')).toHaveCount(0)
  await expect(page.getByText('No samples booked for today')).toHaveCount(0)
})

test('Shell: help on every page, one word for seen, a role written out, no duplicate Help or Settings', async ({
  page,
}) => {
  // The help button is there on Home, which had none.
  await openHome(page)
  const help = page.getByRole('button', { name: 'Help for this page' })
  await expect(help).toBeVisible()
  await help.click()
  await expect(
    page.getByRole('link', { name: 'Help and shortcuts' }),
  ).toBeVisible()
  await page.keyboard.press('Escape')

  // The bell uses the Inbox's words.
  await page.getByRole('button', { name: /^Notifications/ }).click()
  await expect(
    page.getByRole('button', { name: 'Mark all seen' }),
  ).toBeVisible()
  await expect(page.getByText('Mark all read')).toHaveCount(0)
  await page.keyboard.press('Escape')

  // The account menu writes the role out and doesn't repeat what the bar and
  // the sidebar already offer.
  await page.getByRole('button', { name: /^Account/ }).click()
  const menu = page.getByRole('menu')
  await expect(menu).toBeVisible()
  await expect(menu.getByText(/^owner$/)).toHaveCount(0)
  await expect(
    menu.getByRole('menuitem', { name: /Help and shortcuts/ }),
  ).toBeHidden()
  await expect(menu.getByRole('menuitem', { name: 'Settings' })).toBeHidden()
  await expect(menu.getByRole('menuitem', { name: /Sign out/ })).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the menu drawer names the workspace, and Help and Settings are in the account menu', async ({
    page,
  }) => {
    await openHome(page)
    await page.getByRole('button', { name: 'Open navigation' }).click()
    const switcher = page.getByRole('button', { name: /Switch workspace/ })
    const name = (await switcher.innerText()).trim()
    // Not initials that read as a language code.
    expect(name.length).toBeGreaterThan(2)
    await expect(
      page.getByRole('button', { name: 'Help for this page' }),
    ).toBeHidden()

    // The drawer is a modal: close it to reach the bar behind.
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: /^Account/ }).click()
    await expect(
      page.getByRole('menuitem', { name: /Help and shortcuts/ }),
    ).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Settings' })).toBeVisible()
  })
})
