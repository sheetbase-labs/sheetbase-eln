/**
 * Journey: a timer on a checklist item starts from a real notebook, and on a
 * template the same item only says how long it runs, because a template is not
 * a run and has nothing to time.
 */
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { PHONE } from '../phone/phone'
import {
  DESIGN_USER,
  createExperiment,
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(120_000)

const ITEM = 'Incubate the plate with the detection antibody'

async function notebookWithTimedItem(page: Page): Promise<string> {
  const path = await createProject(page, uniqueName('Timer'))
  const id = await createExperiment(page, path, uniqueName('Timer run'))
  await withAdminDb((db) =>
    db.query(
      `INSERT INTO api.blocks(id,record_id,type,payload,"order",created_by_user_id)
       VALUES (gen_random_uuid(),$1,'checklist',$2,99,$3)`,
      [
        id,
        JSON.stringify({
          items: [
            {
              id: 'timed-item',
              text: ITEM,
              checked: false,
              durationSeconds: 1800,
            },
          ],
        }),
        DESIGN_USER,
      ],
    ),
  )
  await open(page, `/experiments/${id}/notebook`)
  await waitForHydration(page)
  return id
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test('a timer on a checklist item starts and counts down', async ({
    page,
  }) => {
    await notebookWithTimedItem(page)
    await page.getByRole('button', { name: /^Start .* timer$/ }).click()
    await expect(page.getByText(/left$/).first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByText('Could not start the timer')).toHaveCount(0)
  })

  test('on a template the timer shows its length and has no start button', async ({
    page,
  }) => {
    const id = await notebookWithTimedItem(page)
    await open(page, `/experiments/${id}/summary`)
    await page.getByRole('button', { name: 'More experiment actions' }).click()
    await page.getByRole('menuitem', { name: 'Save as template' }).click()
    const dialog = page.getByRole('dialog')
    const name = uniqueName('Timer template')
    await dialog
      .getByLabel(/name|title/i)
      .first()
      .fill(name)
    await dialog.getByRole('button', { name: /save/i }).last().click()
    const lookup = () =>
      withAdminDb(
        async (db) =>
          (
            await db.query<{ id: string }>(
              `SELECT id FROM api.notebook_templates WHERE name = $1`,
              [name],
            )
          ).rows[0]?.id ?? '',
      )
    await expect.poll(lookup, { timeout: 20_000 }).not.toBe('')
    await open(page, `/templates/${await lookup()}`)
    await waitForHydration(page)
    await expect(page.getByText(ITEM).first()).toBeVisible()
    await expect(page.getByText(/^Runs for /).first()).toBeVisible()
    await expect(
      page.getByRole('button', { name: /^Start .* timer$/ }),
    ).toHaveCount(0)
  })
})

test.describe('phone', () => {
  test.use({ ...PHONE })

  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test('the timer button sits below the step text', async ({ page }) => {
    await notebookWithTimedItem(page)
    const button = page.getByRole('button', { name: /^Start .* timer$/ })
    await expect(button).toBeVisible()
    const row = page.getByRole('listitem').filter({ has: button })
    const text = await row.getByText(ITEM).boundingBox()
    const box = await button.boundingBox()
    expect(box?.y ?? 0).toBeGreaterThanOrEqual(
      (text?.y ?? 0) + (text?.height ?? 0) - 1,
    )
    // The text keeps the width of the row rather than a narrow column.
    expect(text?.width ?? 0).toBeGreaterThan(200)
  })
})
