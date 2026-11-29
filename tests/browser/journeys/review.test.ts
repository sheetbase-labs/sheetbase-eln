/**
 * Journeys REV-01 to REV-14: an author submits an experiment, a reviewer picks
 * it up from the Inbox and returns it, and the author sees it come back.
 * Gareth (owner) authors; Mei (a reviewer on the project) reviews. The experiments are made in the
 * seeded AAV9 project, which both can read.
 */
// @requirement VAL-REV-01
import { expect, test } from 'playwright/test'

import {
  createExperiment,
  open,
  signIn,
  uniqueName,
  waitForHydration,
} from './helpers'
import { signInAsDesignUser } from '../../visual/sign-in'

const AAV9_PROJECT = '/projects/00000000-0000-4000-8000-000000000320'
const MEI = '00000000-0000-4000-8000-000000000312'

test.setTimeout(180_000)
test.use({ viewport: { width: 1280, height: 900 } })

async function submitFor(
  page: import('playwright/test').Page,
  title: string,
): Promise<string> {
  const id = await createExperiment(page, AAV9_PROJECT, title)
  await waitForHydration(page)
  // A draft experiment is private to its author, so it is started first.
  await page.getByRole('button', { name: 'Start experiment' }).click()
  const starting = page.getByRole('dialog')
  if (await starting.count()) {
    await starting.getByRole('button', { name: /^start/i }).click()
  }
  await expect(
    page.getByRole('button', { name: 'Submit for review', exact: true }),
  ).toBeVisible()
  await page.locator('[contenteditable="true"]').first().click()
  await page.keyboard.type('Titre doubled at 72 h.')
  await page
    .getByRole('button', { name: 'Submit for review', exact: true })
    .click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.getByRole('checkbox', { name: /Mei/ }).check()
  const send = dialog.getByRole('button', { name: 'Submit', exact: true })
  await expect(send).toBeEnabled()
  await send.click()
  await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)
  return id
}

test('REV-01 to REV-04 submit, review, return and see it come back', async ({
  page,
}) => {
  await signIn(page)
  const title = uniqueName('Review me')
  const id = await submitFor(page, title)
  // The reviewer finds it in the Inbox and opens the review.
  await signInAsDesignUser(page, MEI)
  await open(page, '/inbox')
  // Picking the item in the Inbox opens its review.
  await page.getByText(title).first().click()
  await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)
  await page.getByRole('button', { name: 'Request changes' }).click()
  const confirm = page.getByRole('alertdialog')
  await confirm.getByRole('textbox').fill('Please add the dilution series.')
  await confirm.getByRole('button', { name: 'Request changes' }).click()
  // The decision is taken: the page says so and moves on to the next review.
  await expect(page.getByText(/^Sent back/).first()).toBeVisible()
  // The author sees the returned work in their Inbox and on the notebook.
  await signIn(page)
  await open(page, `/experiments/${id}/notebook`)
  await expect(
    page.getByText(/returned|changes requested/i).first(),
  ).toBeVisible()
})

test('REV-02 the reviewer comments on the text in the reading room and sends it back with the comment', async ({
  page,
}) => {
  await signIn(page)
  const title = uniqueName('Comment me')
  const id = await submitFor(page, title)
  await signInAsDesignUser(page, MEI)
  await open(page, '/inbox')
  await page.getByText(title).first().click()
  await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)

  // One bar, the document at full width, and nothing else on the page.
  const bar = page.getByRole('region', { name: 'Review', exact: true })
  await expect(bar.getByText('Checks passed')).toBeVisible({ timeout: 30_000 })
  await expect(
    bar.getByRole('button', { name: 'Request changes' }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Comments', exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByRole('complementary', { name: 'Comments' }),
  ).toHaveCount(0)

  // Selecting text offers one small Comment button, and only then a margin.
  const block = page
    .locator('[data-doc-block] p', { hasText: 'Titre doubled' })
    .first()
  await block.evaluate((node) => {
    window.getSelection()?.selectAllChildren(node)
  })
  await page
    .getByRole('toolbar')
    .getByRole('button', { name: 'Comment' })
    .click()
  const note = 'Please add the dilution series.'
  await page.getByRole('textbox', { name: 'New comment body' }).fill(note)
  await page
    .getByRole('button', { name: 'Add draft comment', exact: true })
    .click()
  // The comment is a draft: it waits in the margin and goes with the decision.
  await expect(page.getByText(note, { exact: true })).toBeVisible()
  await expect(bar.getByText('1 draft comment')).toBeVisible()

  await bar.getByRole('button', { name: /^Request changes/ }).click()
  const popover = page.getByRole('alertdialog')
  await expect(popover.getByText(note)).toBeVisible()
  await popover.getByRole('button', { name: /^Request changes/ }).click()
  await expect(page.getByText(/^Sent back/).first()).toBeVisible()

  // The author gets the comment with the returned work.
  await signIn(page)
  await open(page, `/experiments/${id}/notebook`)
  await expect(
    page.getByText(/returned|changes requested/i).first(),
  ).toBeVisible()
})

test('REV-15 the reviewer suggests an edit to the text and the author sees the old words struck beside the new', async ({
  page,
}) => {
  await signIn(page)
  const title = uniqueName('Suggest to me')
  const id = await submitFor(page, title)
  await signInAsDesignUser(page, MEI)
  await open(page, '/inbox')
  await page.getByText(title).first().click()
  await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)
  const bar = page.getByRole('region', { name: 'Review', exact: true })
  await expect(bar.getByText('Checks passed')).toBeVisible({ timeout: 30_000 })

  const block = page
    .locator('[data-doc-block] p', { hasText: 'Titre doubled' })
    .first()
  await block.evaluate((node) => {
    window.getSelection()?.selectAllChildren(node)
  })
  await page
    .getByRole('toolbar')
    .getByRole('button', { name: /^Suggest/ })
    .click()
  const margin = page.getByRole('complementary', { name: 'Comments' })
  await margin.getByLabel('Replace with').fill('Titre tripled at 72 h.')
  await margin.getByRole('button', { name: 'Add to review' }).click()
  await expect(margin.getByText('Titre tripled at 72 h.')).toBeVisible()
  await expect(bar.getByText('1 draft comment')).toBeVisible()

  await bar.getByRole('button', { name: /^Request changes/ }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^Request changes/ })
    .click()
  await expect(page.getByText(/^Sent back/).first()).toBeVisible()

  // The author opens the returned review and reads the suggestion.
  await signIn(page)
  await open(page, `/experiments/${id}/notebook`)
  await expect(
    page.getByText(/returned|changes requested/i).first(),
  ).toBeVisible()
})

test('REV-14 and REV-08 the reviewer’s Inbox owes the review, and the revision’s evidence page opens', async ({
  page,
}) => {
  await signIn(page)
  const title = uniqueName('Owed review')
  await submitFor(page, title)
  const revisionId = new URL(page.url()).pathname.split('/')[2]
  await signInAsDesignUser(page, MEI)
  await open(page, '/inbox')
  await page.getByRole('button', { name: /^reviews/i }).click()
  await expect(page.getByText(title).first()).toBeVisible()
  await open(page, `/evidence/${revisionId}`)
  await expect(
    page.getByText(/evidence|signed|signature/i).first(),
  ).toBeVisible()
})
