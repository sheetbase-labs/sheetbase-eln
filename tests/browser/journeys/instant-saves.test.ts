import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  createProject,
  open,
  pickRecord,
  signIn,
  uniqueName,
  withAdminDb,
} from './helpers'

// Saves on the shared instant path (src/lib/instant): the screen changes the
// moment someone acts, the save runs behind it, and a refusal is taken back
// with the reason shown and the typing kept. Samples are the pilot area.

test.setTimeout(150_000)

test.use({ viewport: { width: 1400, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

async function newSample(page: Page, name: string): Promise<string> {
  await open(page, '/samples?new=true')
  const dialog = page.getByRole('dialog')
  await pickRecord(
    page,
    dialog.getByRole('button', { name: /^Project/ }),
    'AAV9 process transfer',
  )
  await dialog.getByLabel(/^Name/).fill(name)
  await dialog.getByLabel(/^Quantity/).fill('10')
  await dialog.getByRole('button', { name: 'Register sample' }).click()
  await expect(page).toHaveURL(/\/samples\/[0-9a-f-]{36}/)
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible()

  return new URL(page.url()).pathname
}

// Holds a save on the server for `ms` so the test can look at the screen
// while it is still saving.
async function slowSaves(page: Page, ms: number): Promise<void> {
  await page.route(/\/rpc\/(archive|restore|edit)_sample/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms))
    await route.fulfill({ response: await route.fetch() })
  })
}

async function editName(page: Page, name: string, reason: string) {
  await page.getByRole('button', { name: 'More sample actions' }).click()
  await page.getByRole('menuitem', { name: /^Edit details/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Name/).fill(name)
  await dialog.getByLabel(/^Reason for the change/).fill(reason)
  await dialog.getByRole('button', { name: /^Save/ }).click()
}

test('INSTANT-J01 archiving a sample shows at once and stays once the server agrees', async ({
  page,
}) => {
  const path = await newSample(page, uniqueName('Instant'))
  await slowSaves(page, 2500)

  await page.getByRole('button', { name: 'More sample actions' }).click()
  await page.getByRole('menuitem', { name: /^Archive/ }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('No longer needed')

  const saved = page.waitForResponse(/\/rpc\/archive_sample/)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Confirm' })
    .click()

  // Shown well before the server answers (it takes 2.5 s here).
  await expect(
    page.getByRole('button', { name: 'Restore sample…' }),
  ).toBeVisible({ timeout: 1000 })
  expect((await saved).ok()).toBe(true)
  await expect(
    page.getByRole('button', { name: 'Restore sample…' }),
  ).toBeVisible()

  // Archived out of the In stock list at once, and the history has it.
  await open(page, `${path}/history`)
  await expect(page.getByText('No longer needed').first()).toBeVisible()
})

test('INSTANT-J02 a refused save is taken back, says why and keeps the typing', async ({
  page,
}) => {
  const name = uniqueName('Refused')
  await newSample(page, name)
  await page.route(/\/rpc\/edit_sample/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({
        error: {
          category: 'permission_denied',
          message: 'permission denied for function edit_sample',
        },
      }),
    })
  })

  await editName(page, 'A name I am not allowed to give', 'Typo')

  // The new name shows at once...
  await expect(
    page.getByRole('heading', { name: 'A name I am not allowed to give' }),
  ).toBeVisible({ timeout: 1000 })
  // ...then the refusal puts the old one back, says why, and reopens the
  // dialog with what was typed.
  await expect(
    page.getByText('You don’t have access to that sample.'),
  ).toBeVisible()
  // The reopened dialog hides the page from the accessibility tree.
  await expect(
    page.getByRole('heading', { name, level: 1, includeHidden: true }),
  ).toBeVisible()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel(/^Name/)).toHaveValue(
    'A name I am not allowed to give',
  )
  await expect(dialog.getByLabel(/^Reason for the change/)).toHaveValue('Typo')
})

test('INSTANT-J03 another person’s edit shows live, and a clash keeps their change and my typing', async ({
  page,
  browser,
}) => {
  const path = await newSample(page, uniqueName('Shared'))

  const other = await browser.newContext({
    viewport: { width: 1400, height: 900 },
  })

  const them = await other.newPage()
  await signIn(them)
  await open(them, path)

  // They rename it; my open page follows without a reload.
  await editName(them, 'Renamed by them', 'Their change')
  await expect(
    page.getByRole('heading', { name: 'Renamed by them' }),
  ).toBeVisible()

  // Quick repeated edits of mine queue behind each other and both land.
  await slowSaves(page, 1200)
  await editName(page, 'Mine one', 'First')
  await editName(page, 'Mine two', 'Second')
  await expect(page.getByRole('heading', { name: 'Mine two' })).toBeVisible()
  await expect(them.getByRole('heading', { name: 'Mine two' })).toBeVisible()

  // I save slowly; they save first. The server refuses mine: theirs shows,
  // and my typing comes back to try again.
  await slowSaves(page, 2500)
  await editName(page, 'My slow change', 'Slow')
  await editName(them, 'Their quick change', 'Quick')
  await expect(
    page.getByText('Someone else changed this sample first.', { exact: false }),
  ).toBeVisible()
  await expect(
    page.getByRole('heading', {
      name: 'Their quick change',
      includeHidden: true,
    }),
  ).toBeVisible()
  await expect(page.getByRole('dialog').getByLabel(/^Name/)).toHaveValue(
    'My slow change',
  )
  await other.close()
})

test('INSTANT-J04 Undo after archiving brings the row back to the list at once', async ({
  page,
}) => {
  const name = uniqueName('Undo me')
  const path = await newSample(page, name)
  const id = path.split('/').pop() ?? ''
  await slowSaves(page, 2000)

  await page.getByRole('button', { name: 'More sample actions' }).click()
  await page.getByRole('menuitem', { name: /^Archive/ }).click()
  await page.getByRole('dialog').getByRole('textbox').fill('Try undo')
  // A double click saves once.
  const archived = page.waitForResponse(/\/rpc\/archive_sample/)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Confirm' })
    .dblclick()

  // Back on the list while the server is still saving: the row has left.
  await page.goBack()
  const row = page.locator(`a[href*="${id}"]:visible`)
  await expect(row).toHaveCount(0, { timeout: 1000 })
  await archived
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(1)

  // Undo puts it back before the server answers, and it stays.
  await page
    .locator('[data-sonner-toast]')
    .getByRole('button', { name: 'Undo' })
    .click()
  await expect(row.first()).toBeVisible({ timeout: 1000 })
  await page.waitForResponse(/\/rpc\/restore_sample/)
  await page.waitForTimeout(1000)
  await expect(row.first()).toBeVisible()
})

test('INSTANT-J05 a save refused after leaving the page offers to open the sample, with the typing kept', async ({
  page,
}) => {
  await newSample(page, uniqueName('Left'))
  await page.route(/\/rpc\/edit_sample/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { category: 'permission_denied', message: 'permission denied' },
      }),
    })
  })

  await editName(page, 'Typed before leaving', 'Leaving')
  await page.getByRole('link', { name: 'Home' }).first().click()
  await expect(page).not.toHaveURL(/\/samples\//)

  const toast = page.locator('[data-sonner-toast]', {
    hasText: 'You don’t have access to that sample.',
  })

  await toast.getByRole('button', { name: 'Open sample' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel(/^Name/)).toHaveValue('Typed before leaving')
  await expect(dialog.getByLabel(/^Reason for the change/)).toHaveValue(
    'Leaving',
  )
})

test('INSTANT-J06 typing in a dialog is kept while an earlier save and its read-back land', async ({
  page,
}) => {
  await newSample(page, uniqueName('Typing'))
  // The save takes a while, and so does every read after it.
  await slowSaves(page, 1500)
  await editName(page, uniqueName('First'), 'One')
  await page.route(/\/api\/db\/(?!rpc\/)/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({ response: await route.fetch() })
  })

  // Reopened at once, typed into while the first save lands.
  await page.getByRole('button', { name: 'More sample actions' }).click()
  await page.getByRole('menuitem', { name: /^Edit details/ }).click()
  const notes = page.getByRole('dialog').getByLabel(/^Notes/)
  await notes.click()
  await notes.pressSequentially('typed across the save landing', {
    delay: 100,
  })
  await page.waitForTimeout(3500)

  await expect(notes).toHaveValue('typed across the save landing')
  // Reads still held by the slow route would otherwise end after the test.
  await page.unrouteAll({ behavior: 'ignoreErrors' })
})

// A record of a lab-defined kind (AAV vectors in the demo seed), opened on
// the shared record page.
async function vectorPath(): Promise<string> {
  const id = await withAdminDb(
    async (db) =>
      (
        await db.query<{ id: string }>(
          `SELECT r.id FROM api.records r
            WHERE r.kind = 'aav_vector' AND r.model_version_id IS NOT NULL
              AND r.deleted_at IS NULL AND r.archived_at IS NULL
              AND r.locked_at IS NULL
            ORDER BY r.identifier DESC LIMIT 1`,
        )
      ).rows[0]?.id,
  )

  expect(id).toBeTruthy()

  return `/records/${id}`
}

async function editApplication(page: Page, value: string) {
  await page.getByRole('button', { name: 'Edit', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Application/).fill(value)
  await dialog.getByRole('button', { name: 'Save details' }).click()
}

test('INSTANT-R01 a record field edit shows at once, lands, and shows live for someone else', async ({
  page,
  browser,
}) => {
  const path = await vectorPath()
  const value = uniqueName('Gene therapy')

  const other = await browser.newContext({
    viewport: { width: 1400, height: 900 },
  })

  const them = await other.newPage()
  await signIn(them)
  await open(them, path)
  await open(page, path)
  await page.route(/\/rpc\/update_record_custom_fields/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500))
    await route.fulfill({ response: await route.fetch() })
  })

  const saved = page.waitForResponse(/\/rpc\/update_record_custom_fields/)
  await editApplication(page, value)

  // Shown well before the server answers (it takes 2.5 s here).
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 1000 })
  await expect(page.getByText(value)).toBeVisible({ timeout: 1000 })
  expect((await saved).ok()).toBe(true)
  await expect(page.getByText(value)).toBeVisible()

  // Their open page follows without a reload, and a reload keeps it.
  await expect(them.getByText(value)).toBeVisible()
  await open(page, path)
  await expect(page.getByText(value)).toBeVisible()
  await other.close()
})

test('INSTANT-R02 a refused record edit is taken back, says why and keeps the typing', async ({
  page,
}) => {
  const path = await vectorPath()
  const value = uniqueName('Not allowed')
  await open(page, path)
  await page.route(/\/rpc\/update_record_custom_fields/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({
        error: { category: 'permission_denied', message: 'permission denied' },
      }),
    })
  })

  await editApplication(page, value)
  await expect(page.getByText(value)).toBeVisible({ timeout: 1000 })

  await expect(
    page.getByText('You don’t have access to edit this record.'),
  ).toBeVisible()
  await expect(page.getByRole('dialog').getByLabel(/^Application/)).toHaveValue(
    value,
  )
  // Closing the dialog drops the typing; the record shows the old value.
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText(value)).toBeHidden()
})

test('INSTANT-R03 retiring a registry entry shows at once, and Undo brings it back at once', async ({
  page,
}) => {
  const id = await withAdminDb(
    async (db) =>
      (
        await db.query<{ id: string }>(
          `SELECT id FROM api.records WHERE kind = 'antibody'
            AND deleted_at IS NULL AND archived_at IS NULL AND locked_at IS NULL
            ORDER BY identifier DESC LIMIT 1`,
        )
      ).rows[0]?.id,
  )

  expect(id).toBeTruthy()
  await open(page, `/records/${id}`)
  await page.route(/\/rpc\/(archive|restore)_record/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000))
    await route.fulfill({ response: await route.fetch() })
  })

  const banner = page.getByText('This entry is retired.')
  const retired = page.waitForResponse(/\/rpc\/archive_record/)
  await page.getByRole('button', { name: 'More record actions' }).click()
  await page.getByRole('menuitem', { name: 'Retire' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Retire' }).click()

  // Shown well before the server answers (it takes 2 s here).
  await expect(banner).toBeVisible({ timeout: 1000 })
  expect((await retired).ok()).toBe(true)
  await expect(banner).toBeVisible()

  const restored = page.waitForResponse(/\/rpc\/restore_record/)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(banner).toBeHidden({ timeout: 1000 })
  expect((await restored).ok()).toBe(true)
  await open(page, `/records/${id}`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(banner).toBeHidden()
})

test('INSTANT-R04 renaming an experiment moves the pane title at once, and a refusal puts it back', async ({
  page,
}) => {
  const project = await createProject(page, uniqueName('Rename project'))
  const before = uniqueName('Rename me')
  const id = await createExperiment(page, project, before)
  const after = uniqueName('Renamed')

  const paneTitle = (title: string) =>
    page.locator(`[data-pane-title="${title}"]`)

  const rename = async (title: string) => {
    const field = page.getByRole('textbox', { name: 'Notebook title' })
    await field.fill(title)
    await field.press('Enter')
  }

  await open(page, `/experiments/${id}`)
  await expect(paneTitle(before)).toHaveCount(1)

  // The rename takes 2 s on the server here; the pane title follows at once.
  let refuse = false
  await page.route(/\/api\/db\/records\?id=eq\./, async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback()

    await new Promise((resolve) => setTimeout(resolve, 2000))

    if (refuse)
      return route.fulfill({
        status: 403,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { category: 'permission_denied', message: 'denied' },
        }),
      })

    return route.fulfill({ response: await route.fetch() })
  })

  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === 'PATCH' &&
      /\/api\/db\/records/.test(response.url()),
  )

  await rename(after)
  await expect(paneTitle(after)).toHaveCount(1, { timeout: 1000 })
  expect((await saved).ok()).toBe(true)
  await expect(paneTitle(after)).toHaveCount(1)

  // Refused: the new name shows, then the old one comes back with the reason.
  refuse = true
  await rename('Not this name')
  await expect(paneTitle('Not this name')).toHaveCount(1, { timeout: 1000 })
  await expect(page.getByText('Couldn’t rename the record')).toBeVisible()
  await expect(paneTitle(after)).toHaveCount(1)
  await expect(
    page.getByRole('textbox', { name: 'Notebook title' }),
  ).toHaveValue(after)
})

test('INSTANT-R05 an experiment in an archived project offers no rename', async ({
  page,
}) => {
  const project = await createProject(page, uniqueName('Archived project'))
  const title = uniqueName('Fixed name')
  const id = await createExperiment(page, project, title)

  await open(page, `/experiments/${id}`)
  await expect(
    page.getByRole('textbox', { name: 'Notebook title' }),
  ).toBeVisible()

  await withAdminDb((db) =>
    db.query(`UPDATE api.projects SET archived_at = now() WHERE id = $1`, [
      project.split('/').pop(),
    ]),
  )
  await open(page, `/experiments/${id}`)
  await expect(page.locator(`[data-pane-title="${title}"]`)).toHaveCount(1)
  await expect(
    page.getByRole('textbox', { name: 'Notebook title' }),
  ).toHaveCount(0)
})
