import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { DESIGN_USER_IDS } from '../visual/design-states'
import { signInAsDesignUser } from '../visual/sign-in'
import { waitForHydration } from './journeys/helpers'
import { PHONE } from './phone/phone'

test.setTimeout(120_000)

const NOBODY = '99999999-9999-4999-8999-999999999999'

async function open(page: Page, path: string) {
  await page.goto(path)
  await waitForHydration(page)
}

/** Every read of lab data fails; signing in and the shell still work. */
async function failReads(page: Page) {
  await page.route(/\/api\//, (route) =>
    /session|workspace_memberships|auth|\/events|workspace_layout/.test(
      route.request().url(),
    )
      ? route.continue()
      : route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: '{"message":"boom","code":"XX000"}',
        }),
  )
}

test.beforeEach(async ({ page }) => {
  await signInAsDesignUser(page, DESIGN_USER_IDS.gareth)
})

for (const path of [
  '/samples',
  '/shipments',
  '/plates',
  '/stocktake',
  '/requests',
  '/studies',
  '/search?q=titre',
]) {
  test(`${path} says it couldn’t load, and never that the lab is empty`, async ({
    page,
  }) => {
    await failReads(page)
    await open(page, path)

    await expect(
      page.getByRole('main').getByRole('button', { name: 'Try again' }).first(),
    ).toBeVisible({ timeout: 30_000 })

    await expect(
      page.getByRole('main').getByText(/^No .* yet\.?$|^Nothing matches/),
    ).toHaveCount(0)
  })
}

for (const path of [
  `/samples/${NOBODY}`,
  `/reports/${NOBODY}`,
  `/protocols/${NOBODY}`,
  `/instruments/${NOBODY}`,
  '/r/ZZZ-9999',
]) {
  test(`${path} keeps the page header and offers a way on`, async ({
    page,
  }) => {
    await open(page, path)
    const main = page.getByRole('main')

    await expect(
      main.getByText(/found|Nothing has this code/).first(),
    ).toBeVisible({
      timeout: 30_000,
    })
    await expect(main.locator('header').first()).toBeVisible()
    await expect(
      main.locator('a[href], button').filter({ visible: true }).first(),
    ).toBeVisible()
  })
}

test('Tab shows where you are with a visible outline', async ({ page }) => {
  await open(page, '/samples')

  for (let step = 0; step < 8; step += 1) {
    await page.keyboard.press('Tab')

    const mark = await page.evaluate(() => {
      const at = document.activeElement

      if (!at || at === document.body) return null
      const style = getComputedStyle(at)

      return {
        outline: style.outlineStyle !== 'none' ? style.outlineWidth : '0px',
        shadow: style.boxShadow,
      }
    })

    expect(mark, `step ${step} has focus somewhere`).not.toBeNull()
    expect(
      mark!.outline !== '0px' || mark!.shadow !== 'none',
      `step ${step} is marked`,
    ).toBe(true)
  }
})

test('Enter on the menu of a row opens the menu, not the record', async ({
  page,
}) => {
  await open(page, '/saved-searches')

  const menu = page
    .getByRole('button', { name: /^Options for saved search/ })
    .first()

  await menu.focus()
  await page.keyboard.press('Enter')

  await expect(page.getByRole('menuitem').first()).toBeVisible()
  await expect(page).toHaveURL(/saved-searches/)
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
})

test('a list shows its keyboard hint below the row, not over the headers', async ({
  page,
}) => {
  await open(page, '/materials')

  const link = page
    .getByRole('main')
    .locator('tbody a[href]')
    .filter({ visible: true })
    .first()

  await link.hover()

  const hint = page.locator('.mx-pill')
  await expect(hint).toBeVisible()
  const [row, box] = [await link.boundingBox(), await hint.boundingBox()]
  expect(box!.y).toBeGreaterThanOrEqual(row!.y + row!.height)
})

test.describe('on a phone', () => {
  test.use({ ...PHONE })

  test('menu rows are tall enough to tap', async ({ page }) => {
    await open(page, '/samples/SMP-2252')

    await page
      .getByRole('main')
      .getByRole('button', { name: /more|actions/i })
      .filter({ visible: true })
      .first()
      .click()

    const rows = page.getByRole('menuitem')
    await expect(rows.first()).toBeVisible()

    for (const row of await rows.all())
      // The menu grows to full size as it opens.
      await expect
        .poll(async () => (await row.boundingBox())!.height)
        .toBeGreaterThanOrEqual(40)
  })
})
