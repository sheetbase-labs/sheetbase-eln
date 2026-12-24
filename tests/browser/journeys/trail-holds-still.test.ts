import { expect, test } from 'playwright/test'

import { open, signIn } from './helpers'

const EXPERIMENT = '00000000-0000-4000-8000-000000000351'

test('TRAIL-01 an experiment page shows its trail whole, so a click on it never lands on a link that moves', async ({
  page,
}) => {
  // The project's name is read apart from the experiment and arrives late. The
  // trail used to be drawn first with a stand-in name and again when the name
  // came, moving the links after it under the pointer.
  await page.route('**/api/db-batch', async (route) => {
    if ((route.request().postData() ?? '').includes('projects'))
      await new Promise((resolve) => setTimeout(resolve, 3_000))
    await route.continue().catch(() => undefined)
  })
  await signIn(page)
  await open(page, `/experiments/${EXPERIMENT}`)

  const trail = page.getByRole('navigation', { name: 'Breadcrumb' })
  const link = trail.getByRole('link', { name: 'Experiments' })

  await expect(link).toBeVisible({ timeout: 20_000 })

  const first = await trail.innerText()
  const box = await link.boundingBox()

  await page.waitForTimeout(4_000)
  expect(await trail.innerText()).toBe(first)
  expect(await link.boundingBox()).toEqual(box)

  await link.click()
  await expect(page).toHaveURL(/\/experiments$/)
})
