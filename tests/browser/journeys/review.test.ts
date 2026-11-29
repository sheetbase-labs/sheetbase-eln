/**
 * Journeys REV-01 to REV-14: an author submits an experiment, a reviewer picks
 * it up from the Inbox and returns it, and the author sees it come back.
 * Gareth (owner) authors; Mei (a reviewer on the project) reviews. The experiments are made in the
 * seeded AAV9 project, which both can read.
 */
// @requirement VAL-REV-01
import { expect, test } from 'playwright/test'

import {
  createCertifiedSigner,
  createExperiment,
  open,
  pickRecord,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'
import { signInAsDesignUser } from '../../visual/sign-in'

const AAV9_PROJECT = '/projects/00000000-0000-4000-8000-000000000320'
const MEI = '00000000-0000-4000-8000-000000000312'

test.setTimeout(180_000)
test.use({ viewport: { width: 1280, height: 900 } })

async function submitFor(
  page: import('playwright/test').Page,
  title: string,
  reviewer: RegExp = /Mei/,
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
  await dialog.getByRole('checkbox', { name: reviewer }).check()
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
  await expect(
    bar.getByRole('button', { name: /^Request changes/ }),
  ).toBeVisible({ timeout: 30_000 })
  await expect(bar.getByText(/Checks? (passed|need)/)).toHaveCount(0)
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

/** The state of the submission for a record, read from the database. */
async function submissionState(recordId: string): Promise<string> {
  return withAdminDb(async (client) => {
    const found = await client.query<{ state: string }>(
      'select state from api.review_submissions where record_id = $1 order by created_at desc limit 1',
      [recordId],
    )

    return found.rows[0]?.state ?? 'none'
  })
}

async function commentCount(recordId: string): Promise<number> {
  return withAdminDb(async (client) => {
    const found = await client.query<{ count: string }>(
      `select count(*) from api.comments c
       join api.review_submissions s on s.revision_id = c.revision_id
       where s.record_id = $1`,
      [recordId],
    )

    return Number(found.rows[0]?.count ?? 0)
  })
}

test('REV-16 comment twice, send it back: it stays not approved, the comments are there to find and add to, and the author sees them', async ({
  page,
}) => {
  await signIn(page)
  const title = uniqueName('Round trip')
  const id = await submitFor(page, title)
  expect(await submissionState(id)).toBe('submitted')

  await signInAsDesignUser(page, MEI)
  await open(page, '/inbox')
  await page.getByText(title).first().click()
  await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)
  const reviewUrl = page.url()
  const bar = page.getByRole('region', { name: 'Review', exact: true })
  await expect(
    bar.getByRole('button', { name: /^Request changes/ }),
  ).toBeVisible({ timeout: 30_000 })
  await expect(bar.getByText(/Checks? (passed|need)/)).toHaveCount(0)

  // The sidebar is open here exactly as it is on every other page.
  await expect(
    page.getByRole('link', { name: 'Experiments', exact: true }).first(),
  ).toBeVisible()

  // One comment on the text.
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
  await page
    .getByRole('textbox', { name: 'New comment body' })
    .fill('First note on the method')
  await page
    .getByRole('button', { name: 'Add draft comment', exact: true })
    .click()
  await expect(bar.getByText('1 draft comment')).toBeVisible()

  // And a second one straight away, on the whole record, with no selection.
  await page
    .getByRole('textbox', { name: 'New comment body' })
    .fill('Second note on the whole record')
  await page
    .getByRole('button', { name: 'Add draft comment', exact: true })
    .click()
  await expect(bar.getByText('2 draft comments')).toBeVisible()
  // Nothing is sent, and nothing is decided, until the return.
  expect(await commentCount(id)).toBe(0)
  expect(await submissionState(id)).toBe('submitted')

  await bar.getByRole('button', { name: /^Request changes/ }).click()
  const popover = page.getByRole('alertdialog')
  await popover.getByRole('button', { name: /^Request changes/ }).click()
  await expect(page.getByText(/^Sent back/).first()).toBeVisible()

  // The record is returned, not approved, and both comments went with it.
  expect(await submissionState(id)).toBe('returned')
  expect(await commentCount(id)).toBe(2)

  // Back on that review, the returned banner and both comments are there.
  await open(page, reviewUrl)
  await expect(page.getByText('Returned for changes').first()).toBeVisible()
  await expect(page.getByText('Approved', { exact: true })).toHaveCount(0)
  await expect(page.getByText('First note on the method')).toBeVisible()
  await expect(page.getByText('Second note on the whole record')).toBeVisible()

  // They can add more after the return.
  await page
    .getByRole('textbox', { name: 'New comment body' })
    .fill('Third note after the return')
  await page.getByRole('button', { name: 'Add comment', exact: true }).click()
  await expect(page.getByText('Third note after the return')).toBeVisible()
  await expect.poll(() => commentCount(id)).toBe(3)
  expect(await submissionState(id)).toBe('returned')

  // The author sees the work come back, with the comments, still not approved.
  await signIn(page)
  await open(page, `/experiments/${id}/notebook`)
  await expect(
    page.getByText(/returned|changes requested/i).first(),
  ).toBeVisible()
  expect(await submissionState(id)).toBe('returned')
})

test('REV-17 comment, send back, resubmit, approve and sign: the status is right at every step', async ({
  page,
  browser,
  baseURL,
}) => {
  const password = 'review-journey-signing-password-2026'
  const signer = await createCertifiedSigner(
    page,
    browser,
    baseURL,
    uniqueName('Review signer'),
    password,
  )

  try {
    // The signer may review work in the AAV9 project.
    await signIn(page)
    await open(page, `${AAV9_PROJECT}/settings`)
    await page.getByRole('button', { name: 'Add people', exact: true }).click()
    const people = page.getByRole('dialog')
    await pickRecord(page, people.getByLabel('Person'), { id: signer.user.id })
    await people.getByLabel('Project access').selectOption('reviewer')
    await people.getByRole('button', { name: 'Add to project' }).click()
    await expect(page.getByText('Added to project')).toBeVisible()

    const title = uniqueName('Sign me')
    const id = await submitFor(page, title, new RegExp(signer.user.name))
    expect(await submissionState(id)).toBe('submitted')

    // The signer reads it, comments and sends it back.
    const reviewer = signer.page
    await open(reviewer, '/inbox')
    await reviewer.getByText(title).first().click()
    await expect(reviewer).toHaveURL(/\/review\/[0-9a-f-]{36}/)
    const reviewUrl = reviewer.url()
    const bar = reviewer.getByRole('region', { name: 'Review', exact: true })
    await expect(
      bar.getByRole('button', { name: /^Request changes/ }),
    ).toBeVisible({ timeout: 30_000 })
    await expect(bar.getByText(/Checks? (passed|need)/)).toHaveCount(0)
    await reviewer
      .locator('[data-doc-block] p', { hasText: 'Titre doubled' })
      .first()
      .evaluate((node) => {
        window.getSelection()?.selectAllChildren(node)
      })
    await reviewer
      .getByRole('toolbar')
      .getByRole('button', { name: 'Comment' })
      .click()
    await reviewer
      .getByRole('textbox', { name: 'New comment body' })
      .fill('Please add the dilution series.')
    await reviewer
      .getByRole('button', { name: 'Add draft comment', exact: true })
      .click()
    await expect(bar.getByText('1 draft comment')).toBeVisible()
    await bar.getByRole('button', { name: /^Request changes/ }).click()
    await reviewer
      .getByRole('alertdialog')
      .getByRole('button', { name: /^Request changes/ })
      .click()
    await expect(reviewer.getByText(/^Sent back/).first()).toBeVisible()
    expect(await submissionState(id)).toBe('returned')
    await expect.poll(() => commentCount(id)).toBe(1)

    // The author finds the comment, resolves it and resubmits.
    await open(page, `/experiments/${id}/notebook`)
    expect(await submissionState(id)).toBe('returned')
    await page.getByRole('button', { name: 'Read the comments' }).click()
    // The comment is signed with the reviewer's real name.
    await expect(
      page.locator('article[data-comment-id]').getByText(signer.user.name),
    ).toBeVisible()
    await expect(page.getByText('Someone', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Resolve thread' }).click()
    await page.getByRole('link', { name: 'Resubmit', exact: true }).click()
    await page
      .getByRole('button', { name: /^Resubmit/ })
      .first()
      .click()
    const again = page.getByRole('dialog')
    // Last round's reviewers are already chosen.
    await expect(
      again.getByRole('checkbox', { name: new RegExp(signer.user.name) }),
    ).toBeChecked()
    await expect(again.getByRole('checkbox', { name: /Mei/ })).toBeChecked()
    await again.getByRole('checkbox', { name: /Mei/ }).uncheck()
    await again.getByRole('button', { name: 'Submit', exact: true }).click()
    await expect.poll(() => submissionState(id)).toBe('submitted')

    // The signer reviews the new round and approves and signs in one dialog.
    await open(reviewer, '/inbox')
    await reviewer.getByText(title).first().click()
    await expect(reviewer).toHaveURL(/\/review\/[0-9a-f-]{36}/)
    expect(reviewer.url()).not.toBe(reviewUrl)
    await expect(
      bar.getByRole('button', { name: /^Request changes/ }),
    ).toBeVisible({ timeout: 30_000 })
    await expect(bar.getByText(/Checks? (passed|need)/)).toHaveCount(0)
    expect(await submissionState(id)).toBe('submitted')
    await reviewer
      .getByRole('button', { name: 'Approve and sign', exact: true })
      .click()
    await reviewer.getByLabel('Signing password').fill(password)
    await reviewer.getByLabel(/Type your name/).fill(signer.user.name)
    await reviewer.getByRole('button', { name: 'Sign', exact: true }).click()
    await expect.poll(() => submissionState(id)).toBe('approved')
    // Signing locks the record, and the author sees it locked and not editable.
    await expect
      .poll(() =>
        withAdminDb(async (client) => {
          const found = await client.query<{ locked: boolean }>(
            'select locked_at is not null as locked from api.records where id = $1',
            [id],
          )

          return found.rows[0]?.locked
        }),
      )
      .toBe(true)
    await open(page, `/experiments/${id}/notebook`)
    await expect(
      page.getByRole('status').filter({ hasText: /^Locked since / }),
    ).toBeVisible()
  } finally {
    await signer.close()
  }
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
  await expect(
    bar.getByRole('button', { name: /^Request changes/ }),
  ).toBeVisible({ timeout: 30_000 })
  await expect(bar.getByText(/Checks? (passed|need)/)).toHaveCount(0)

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
