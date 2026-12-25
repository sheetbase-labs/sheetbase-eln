import { expect, test } from 'playwright/test'

import { open, signIn } from './helpers'

test.setTimeout(120_000)
// A real 2x screen: the browser itself runs at 2x (emulating it makes a
// sandboxed frame report half its width, which no person's browser does).
test.use({
  viewport: null,
  launchOptions: {
    ...(process.env.CHROMIUM_PATH
      ? { executablePath: process.env.CHROMIUM_PATH }
      : {}),
    args: ['--force-device-scale-factor=2', '--window-size=1280,900'],
  },
})

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

// The Chemistry SAR page is a plugin screen: its controls come from the plugin
// kit and its table is drawn by the app. Both must work like the rest of it.
test('PLUG-03 the SAR page loads, a select shades a measurement, and a compound link opens the record', async ({
  page,
}) => {
  await open(page, '/plugins/chemistry/sar')

  const frame = page.frameLocator('iframe')
  const registry = frame.getByLabel('Registry')

  await expect(registry).toBeVisible()

  // The frame draws at the width it is given, however sharp the screen is.
  const box = await page.locator('iframe').boundingBox()
  const inner = await frame.locator('body').evaluate(() => innerWidth)

  expect(inner).toBe(Math.round(box?.width ?? 0))
  await expect(registry).toHaveValue('compound')

  // The table is the app's own, below the screen.
  const rows = page.getByRole('row')

  await expect(rows.filter({ hasText: 'QZ-002' }).first()).toBeVisible({
    timeout: 60_000,
  })

  // The select is the kit's; picking a measurement shades its column.
  const shade = frame.getByLabel('Shade by')
  const options = await shade.locator('option').allTextContents()

  expect(options.length).toBeGreaterThan(1)
  await shade.selectOption({ index: 1 })
  await expect(shade).not.toHaveValue('')

  // A compound's name is the app's record link: it opens the record.
  const link = page
    .locator('a[data-record-link]')
    .filter({ hasText: 'QZ-002' })
    .first()

  await expect(link).toBeVisible()
  await link.click()
  await expect(page).toHaveURL(/\/records\//)
})

// Drawing is on a canvas, so this follows a person's own clicks: pick a ring,
// put it down, choose the kind of match and search.
test('PLUG-04 a drawn structure is searched for from the structure search page', async ({
  page,
}) => {
  await open(page, '/plugins/chemistry/structure-search')

  const frame = page.frameLocator('iframe')
  const search = frame.getByRole('button', { name: 'Search', exact: true })

  // Nothing drawn: it says so and stays.
  await search.click({ timeout: 30_000 })
  await expect(frame.getByRole('alert')).toHaveText('Draw a structure first.')

  const ring = frame.getByRole('button', { name: 'Benzene ring' })

  await ring.click()
  await expect(ring).toHaveAttribute('aria-pressed', 'true')
  await frame
    .getByLabel('Structure drawing')
    .click({ position: { x: 160, y: 150 } })
  await expect(frame.getByRole('alert')).toHaveText('')

  await frame.getByRole('radio', { name: 'Contains' }).press('ArrowRight')
  await expect(frame.getByRole('radio', { name: 'Similar' })).toBeChecked()
  await search.click()

  await expect
    .poll(() => new URL(page.url()).searchParams.get('q'))
    .toBe('sim:c1ccccc1')
  await expect(
    page.getByText('Results for “sim:c1ccccc1”').first(),
  ).toBeVisible()
})
