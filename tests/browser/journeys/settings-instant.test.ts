import { expect, test } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  open,
  signInAs,
  uniqueName,
} from './helpers'

test.setTimeout(180_000)

test.use({ viewport: { width: 1440, height: 1000 } })

const SAVE = '**/rpc/set_lab_watcher'

// A settings switch answers on the click, whatever the server is doing, and a
// refused save puts it back and says why.
test('a settings switch moves at once, then keeps or undoes the save', async ({
  page,
}) => {
  const owner = await createUser('Instant Owner')
  await createWorkspace(owner, uniqueName('Instant settings'), { setUp: true })
  await signInAs(page, owner)
  await open(page, '/settings/account/watchers')

  const first = page.getByRole('checkbox').first()

  await expect(first).not.toBeChecked()

  // The server takes three seconds; the switch must not wait for it.
  let answer: () => void = () => undefined
  const held = new Promise<void>((resolve) => (answer = resolve))

  await page.route(SAVE, async (route) => {
    await held
    await route.continue()
  })

  await first.click()
  await expect(first).toBeChecked({ timeout: 1000 })

  answer()
  await expect(page.getByText('Saved', { exact: false }).first()).toBeVisible()
  await expect(first).toBeChecked()
  await page.unroute(SAVE)

  // It stays after a reload: the server has it.
  await open(page, '/settings/account/watchers')
  await expect(page.getByRole('checkbox').first()).toBeChecked()

  // A refused save: the switch moves at once, then comes back with the reason.
  let refuse: () => void = () => undefined
  const refusal = new Promise<void>((resolve) => (refuse = resolve))

  await page.route(SAVE, async (route) => {
    await refusal
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Only admins can change this.' }),
    })
  })

  const again = page.getByRole('checkbox').first()

  await again.click()
  await expect(again).not.toBeChecked({ timeout: 1000 })

  refuse()
  // The reason is shown (a toast), and the switch is back where it was.
  await expect(page.locator('[data-sonner-toast]').first()).toBeVisible()
  await expect(again).toBeChecked()
})
