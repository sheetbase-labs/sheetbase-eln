import { expect, test } from 'playwright/test'
import type { Locator, Page } from 'playwright/test'

import {
  createCertifiedSigner,
  createExperiment,
  createProject,
  open,
  pickRecord,
  reload,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
  withBuiltInExperimentWorkflow,
} from './helpers'

/**
 * An archived draft stays readable: it shows the sheet, chart and fit it held,
 * read-only. One in review can't be archived until it is withdrawn, and a signed
 * one not at all, so an archived experiment can always be restored.
 */
test.setTimeout(420_000)

test.use({ viewport: { width: 1280, height: 900 } })

const AAV9_PROJECT = '/projects/00000000-0000-4000-8000-000000000320'

const UNAVAILABLE = /Frozen sheet evidence is unavailable/
const NEW_ROW = /New run — type a condition/

// R's Puromycin data: nls gives Vm 212.7, so the fit is checked against a
// published number.
const RATES = [
  ['Concentration', 'Rate'],
  ['0.02', '76'],
  ['0.02', '47'],
  ['0.06', '97'],
  ['0.06', '107'],
  ['0.11', '123'],
  ['0.11', '139'],
  ['0.22', '159'],
  ['0.22', '152'],
  ['0.56', '191'],
  ['0.56', '201'],
  ['1.1', '207'],
  ['1.1', '200'],
]

async function pasteFromSpreadsheet(page: Page, rows: string[][]) {
  const text = rows.map((row) => row.join('\t')).join('\n')
  await page.evaluate((payload) => {
    const data = new DataTransfer()
    data.setData('text/plain', payload)
    ;(document.activeElement ?? document.body).dispatchEvent(
      new ClipboardEvent('paste', {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    )
  }, text)
}

/** A running experiment holding a sheet, a chart of it and a curve fit. */
async function experimentWithSheet(
  page: Page,
  project: string,
  title: string,
): Promise<string> {
  const id = await createExperiment(page, project, title)
  await waitForHydration(page)
  await page.getByRole('button', { name: 'Start experiment' }).click()
  const starting = page.getByRole('dialog')

  if (await starting.count())
    await starting.getByRole('button', { name: /^start/i }).click()

  await page.locator('[contenteditable="true"]').first().click()
  await page.keyboard.type('Puromycin rates.')
  await page
    .getByRole('button', { name: /^Insert block after/ })
    .first()
    .click()
  await page.getByRole('combobox', { name: /Insert block/ }).fill('Sheet')
  await page
    .getByRole('option', { name: /^Sheet\b/ })
    .first()
    .click()
  await page.getByText(NEW_ROW).click()
  await pasteFromSpreadsheet(page, RATES)
  await expect(page.getByText(/Pasted 12 rows/)).toBeVisible()
  await expect.poll(() => storedRows(id)).toBe(12)

  await page.getByRole('button', { name: 'Chart', exact: true }).click()
  await expect(page.getByText('Live', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Fit a curve to this chart' }).click()
  await page.getByRole('menuitem', { name: 'Michaelis–Menten' }).click()
  await expect(
    page.getByRole('group', { name: /^Analysis block/ }),
  ).toBeVisible({ timeout: 30_000 })

  return id
}

async function storedRows(id: string): Promise<number | undefined> {
  const stored = await withAdminDb((db) =>
    db.query<{ rows: number }>(
      `select coalesce(sum((select count(*) from jsonb_object_keys(state->'localValues'))), 0)::int as rows
         from api.sheet_instances where notebook_record_id = $1`,
      [id],
    ),
  )

  return stored.rows[0]?.rows
}

/**
 * Changes the sheet behind the page to tell a frozen value from a live one. No
 * person can do this, so it writes under the sheet guard's own marker.
 */
async function swapStoredValue(id: string, from: number, to: number) {
  await withAdminDb(async (db) => {
    await db.query('begin')
    await db.query("set local sheetbase.sheet_instance_write = 'rpc-v1'")

    const changed = await db.query(
      `update api.sheet_instances
          set state = regexp_replace(state::text, '\\m' || $2 || '\\M(?!-)', $3, 'g')::jsonb
        where notebook_record_id = $1 and state::text ~ ('\\m' || $2 || '\\M(?!-)')`,
      [id, String(from), String(to)],
    )

    await db.query('commit')
    expect(changed.rowCount).toBe(1)
  })
}

async function archivedAt(id: string): Promise<boolean> {
  const found = await withAdminDb((db) =>
    db.query<{ archived: boolean }>(
      'select archived_at is not null as archived from api.records where id = $1',
      [id],
    ),
  )

  return found.rows[0]?.archived ?? false
}

async function submissionState(id: string): Promise<string> {
  const found = await withAdminDb((db) =>
    db.query<{ state: string }>(
      'select state from api.review_submissions where record_id = $1 order by created_at desc limit 1',
      [id],
    ),
  )

  return found.rows[0]?.state ?? 'none'
}

async function archive(page: Page, id: string) {
  await page.getByRole('button', { name: 'More experiment actions' }).click()
  await page.getByRole('menuitem', { name: 'Archive' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Archive' })
    .click()
  await expect.poll(() => archivedAt(id)).toBe(true)
}

async function restore(page: Page, id: string) {
  await page.getByRole('button', { name: 'Restore notebook' }).click()
  await expect.poll(() => archivedAt(id)).toBe(false)
  await expect(
    page.getByRole('button', { name: 'Restore notebook' }),
  ).toHaveCount(0)
}

/**
 * The boxes open once the usual reviewer is known, who is then ticked already.
 * Waiting for that first keeps the click from unticking them.
 */
async function tick(reviewer: Locator) {
  await expect(reviewer).toBeEnabled({ timeout: 30_000 })
  await reviewer.check()
}

async function submitTo(page: Page, id: string, reviewer: string) {
  await page
    .getByRole('button', { name: 'Submit for review', exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await tick(dialog.getByRole('checkbox', { name: new RegExp(reviewer) }))
  const send = dialog.getByRole('button', { name: 'Submit', exact: true })
  await expect(send).toBeEnabled({ timeout: 30_000 })
  await send.click()
  await expect.poll(() => submissionState(id)).toBe('submitted')
}

async function withdraw(page: Page, id: string) {
  await page.getByRole('button', { name: 'More experiment actions' }).click()
  await page.getByRole('menuitem', { name: 'Withdraw from review…' }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^Withdraw/ })
    .click()
  await expect.poll(() => submissionState(id)).toBe('withdrawn')
}

/** The menu is open and complete, and Archive is not in it. */
async function expectNoArchive(page: Page) {
  await page.getByRole('button', { name: 'More experiment actions' }).click()
  await expect(
    page.getByRole('menuitem', { name: 'Save as template' }),
  ).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Archive' })).toHaveCount(0)
  await page.keyboard.press('Escape')
}

async function expectDraftReadable(page: Page) {
  await expect(
    page.getByRole('button', { name: 'Restore notebook' }),
  ).toBeVisible()
  await expect(
    page.getByRole('gridcell', { name: '207', exact: true }).first(),
  ).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText(UNAVAILABLE)).toHaveCount(0)
  await expect(page.getByText(NEW_ROW)).toHaveCount(0)
  await expect(page.getByText('Live', { exact: true }).first()).toBeVisible()
  await expect(
    page.getByText('y = 212.684·x / (0.0641213 + x)').first(),
  ).toBeVisible({ timeout: 30_000 })
}

async function expectFrozen(page: Page) {
  const frozen = page.getByRole('region', { name: 'Frozen sheet evidence' })
  await expect(frozen).toBeVisible({ timeout: 30_000 })
  await expect(frozen).toContainText('207')
  await expect(frozen).not.toContainText('999')
  await expect(page.getByText(UNAVAILABLE)).toHaveCount(0)
  await expect(page.getByText(/Numbers recorded at submission/)).toBeVisible({
    timeout: 30_000,
  })
}

test('ARCH-01 an archived draft still shows its sheet, chart and fit, and restores to editing', async ({
  page,
}) => {
  await signIn(page)
  const project = await createProject(page, uniqueName('Archive project'))

  const id = await withBuiltInExperimentWorkflow(() =>
    experimentWithSheet(page, project, uniqueName('Draft kept')),
  )

  await archive(page, id)
  await expectDraftReadable(page)

  // Nothing above came from what the page had already loaded.
  await reload(page)
  await expectDraftReadable(page)

  await restore(page, id)
  await page.getByText(NEW_ROW).click()
  await page.keyboard.type('2.2')
  await page.keyboard.press('Enter')
  await expect.poll(() => storedRows(id)).toBe(13)

  // Sent for review, taken back and edited: it is a draft again, so archiving
  // keeps the edit and not what the withdrawn version froze.
  await page
    .getByRole('button', { name: 'Submit for review', exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await tick(dialog.getByRole('checkbox').first())
  const send = dialog.getByRole('button', { name: 'Submit', exact: true })
  await expect(send).toBeEnabled({ timeout: 30_000 })
  await send.click()
  await expect.poll(() => submissionState(id)).toBe('submitted')
  await open(page, `/experiments/${id}/notebook`)
  await withdraw(page, id)
  await reload(page)
  await page.getByText(NEW_ROW).click()
  await page.keyboard.type('4.4')
  await page.keyboard.press('Enter')
  await expect.poll(() => storedRows(id)).toBe(14)
  await archive(page, id)
  await reload(page)
  await expect(
    page.getByRole('gridcell', { name: '4.4', exact: true }).first(),
  ).toBeVisible({ timeout: 30_000 })
  await expect(
    page.getByRole('region', { name: 'Frozen sheet evidence' }),
  ).toHaveCount(0)
})

test('ARCH-02 an experiment in review is not archived until it is withdrawn, and a signed one keeps its frozen values', async ({
  page,
  browser,
  baseURL,
}) => {
  const password = 'archived-sheet-signing-2026'

  const signer = await createCertifiedSigner(
    page,
    browser,
    baseURL,
    uniqueName('Archive reviewer'),
    password,
  )

  try {
    await signIn(page)
    await open(page, `${AAV9_PROJECT}/settings`)
    await page.getByRole('button', { name: 'Add people', exact: true }).click()
    const people = page.getByRole('dialog')
    await pickRecord(page, people.getByLabel('Person'), { id: signer.user.id })
    await people.getByLabel('Project access').selectOption('reviewer')
    await people.getByRole('button', { name: 'Add to project' }).click()
    await expect(page.getByText('Added to project')).toBeVisible()

    const title = uniqueName('Archive review')

    // The list names the built-in status, which a journey that swaps the
    // workflow would change mid-way when both run in one shard.
    const id = await withBuiltInExperimentWorkflow(async () => {
      const made = await experimentWithSheet(page, AAV9_PROJECT, title)

      await submitTo(page, made, signer.user.name)

      // In review: neither its menu nor the list archives it.
      await open(page, `/experiments/${made}/notebook`)
      await expectNoArchive(page)
      await open(page, '/experiments?tab=all')
      await page
        .getByRole('searchbox', { name: 'Search experiments' })
        .fill(title)
      const row = page.getByRole('row', { name: new RegExp(title) })
      await expect(row).toHaveCount(1)
      await row.getByText('In review').click({ modifiers: ['ControlOrMeta'] })
      await expect(row.getByRole('checkbox')).toBeChecked()
      await page.getByRole('button', { name: 'Archive', exact: true }).click()
      await page.getByRole('button', { name: 'Archive 1 record' }).click()
      await expect(
        page.getByText(/It is in review. Withdraw it first/),
      ).toBeVisible()
      await expect(row).toHaveCount(1)
      expect(await archivedAt(made)).toBe(false)

      // Withdrawn: it archives and restores, and can go back for review.
      await open(page, `/experiments/${made}/notebook`)
      await withdraw(page, made)
      await reload(page)
      await archive(page, made)
      await restore(page, made)
      await submitTo(page, made, signer.user.name)

      return made
    })

    const reviewer = signer.page
    await open(reviewer, '/inbox')
    await reviewer.getByText(title).first().click()
    await reviewer
      .getByRole('region', { name: 'Review', exact: true })
      .getByRole('button', { name: 'Approve and sign', exact: true })
      .click({ timeout: 30_000 })
    const signing = reviewer.getByRole('dialog')
    await reviewer.getByLabel('Signing password').fill(password)
    await reviewer.getByLabel(/Type your name/).fill(signer.user.name)
    await signing.getByRole('button', { name: 'Sign', exact: true }).click()
    await expect.poll(() => submissionState(id)).toBe('approved')

    await open(page, `/experiments/${id}/notebook`)
    await expectNoArchive(page)
    await swapStoredValue(id, 207, 999)
    await reload(page)
    await expectFrozen(page)
  } finally {
    await signer.close()
  }
})
