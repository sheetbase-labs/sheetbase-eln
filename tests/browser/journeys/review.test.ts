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
  withBuiltInExperimentWorkflow,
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
  // Start needs the built-in workflow, which a journey that swaps it would
  // take away mid-way when both run in one shard.
  return withBuiltInExperimentWorkflow(async () => {
    const id = await createExperiment(page, AAV9_PROJECT, title)
    await waitForHydration(page)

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
    const reviewerBox = dialog.getByRole('checkbox', { name: reviewer })
    await expect(reviewerBox).toBeEnabled()
    await reviewerBox.check()
    const send = dialog.getByRole('button', { name: 'Submit', exact: true })
    await expect(send).toBeEnabled()
    await send.click()
    await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)
    return id
  })
}

test('REV-01 to REV-04 submit, review, return and see it come back', async ({
  page,
}) => {
  await signIn(page)
  const title = uniqueName('Review me')
  const id = await submitFor(page, title)

  await signInAsDesignUser(page, MEI)
  await open(page, '/inbox')

  await page.getByText(title).first().click()
  await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)
  await page.getByRole('button', { name: 'Request changes' }).click()
  const confirm = page.getByRole('alertdialog')
  await expect(
    confirm.getByText(/They fix it and submit it again/),
  ).toBeVisible()
  await expect(confirm.getByText(/audit trail/)).toHaveCount(0)
  await confirm.getByRole('textbox').fill('Please add the dilution series.')
  await confirm.getByRole('button', { name: 'Request changes' }).click()

  await expect(page.getByText(/^Sent back/).first()).toBeVisible()

  await signIn(page)
  await open(page, '/inbox')
  const returned = page.getByText(title).first()
  await expect(returned).toBeVisible()
  const later = page.getByText(/^Later\s*\d/).first()
  if (await later.count()) {
    const above = (await returned.boundingBox())?.y ?? 0
    const below = (await later.boundingBox())?.y ?? 0
    expect(above).toBeLessThan(below)
  }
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

  await expect(page.getByText(note, { exact: true })).toBeVisible()
  await expect(bar.getByText('1 draft comment')).toBeVisible()

  await bar.getByRole('button', { name: /^Request changes/ }).click()
  const popover = page.getByRole('alertdialog')
  await expect(popover.getByText(note)).toBeVisible()
  await popover.getByRole('button', { name: /^Request changes/ }).click()
  await expect(page.getByText(/^Sent back/).first()).toBeVisible()

  await signIn(page)
  await open(page, `/experiments/${id}/notebook`)
  await expect(
    page.getByText(/returned|changes requested/i).first(),
  ).toBeVisible()
})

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

  await expect(
    page.getByRole('link', { name: 'Experiments', exact: true }).first(),
  ).toBeVisible()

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

  await page
    .getByRole('textbox', { name: 'New comment body' })
    .fill('Second note on the whole record')
  await page
    .getByRole('button', { name: 'Add draft comment', exact: true })
    .click()
  await expect(bar.getByText('2 draft comments')).toBeVisible()

  expect(await commentCount(id)).toBe(0)
  expect(await submissionState(id)).toBe('submitted')

  await bar.getByRole('button', { name: /^Request changes/ }).click()
  const popover = page.getByRole('alertdialog')
  await popover.getByRole('button', { name: /^Request changes/ }).click()
  await expect(page.getByText(/^Sent back/).first()).toBeVisible()

  expect(await submissionState(id)).toBe('returned')
  expect(await commentCount(id)).toBe(2)

  await open(page, reviewUrl)
  await expect(page.getByText('Returned for changes').first()).toBeVisible()
  await expect(page.getByText('Approved', { exact: true })).toHaveCount(0)
  await expect(page.getByText('First note on the method')).toBeVisible()
  await expect(page.getByText('Second note on the whole record')).toBeVisible()

  await page
    .getByRole('textbox', { name: 'New comment body' })
    .fill('Third note after the return')
  await page.getByRole('button', { name: 'Add comment', exact: true }).click()
  await expect(page.getByText('Third note after the return')).toBeVisible()
  await expect.poll(() => commentCount(id)).toBe(3)
  expect(await submissionState(id)).toBe('returned')

  await signIn(page)
  await open(page, `/experiments/${id}/notebook`)
  await expect(
    page.getByText(/returned|changes requested/i).first(),
  ).toBeVisible()
  expect(await submissionState(id)).toBe('returned')
})

test('REV-19 a notebook waiting for review is held still, and withdrawing it opens it for editing again', async ({
  page,
}) => {
  await signIn(page)
  const title = uniqueName('Hold me')
  const id = await submitFor(page, title)

  expect(await submissionState(id)).toBe('submitted')
  await open(page, `/experiments/${id}/notebook`)
  await expect(page.getByText(/Waiting for/).first()).toBeVisible()
  await expect(page.getByText('Titre doubled at 72 h.').first()).toBeVisible()

  // The page says read-only, and it is: clicking the words opens no editor.
  await page.getByText('Titre doubled at 72 h.').first().click()
  await expect(page.locator('[contenteditable="true"]')).toHaveCount(0)

  // The database holds it too, so the API, the assistant and co-editing follow.
  const edit = await page.evaluate(async (recordId) => {
    const sent = await fetch(`/api/db/blocks?record_id=eq.${recordId}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ payload: { type: 'doc', content: [] } }),
    })

    return { ok: sent.ok, text: await sent.text() }
  }, id)

  expect(edit.ok).toBe(false)
  expect(edit.text).toContain('waiting for review')

  // The author takes the submission back, and the notebook can be edited again.
  await page.getByRole('button', { name: 'More experiment actions' }).click()
  await page.getByRole('menuitem', { name: 'Withdraw from review…' }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: /^Withdraw/ })
    .click()
  await expect.poll(() => submissionState(id)).toBe('withdrawn')
  await open(page, `/experiments/${id}/notebook`)
  await page.getByText('Titre doubled at 72 h.').first().click()
  await expect(page.locator('[contenteditable="true"]').first()).toBeVisible({
    timeout: 30_000,
  })
  await page.keyboard.press('End')
  await page.keyboard.type(' Then the plate was re-read.')
  await expect(page.getByText(/Then the plate was re-read/)).toBeVisible()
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

    await open(page, `/experiments/${id}/notebook`)
    expect(await submissionState(id)).toBe('returned')
    await page.getByRole('button', { name: 'Read the comments' }).click()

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

    await expect(
      again.getByRole('checkbox', { name: new RegExp(signer.user.name) }),
    ).toBeChecked()
    await expect(again.getByRole('checkbox', { name: /Mei/ })).toBeChecked()
    await again.getByRole('checkbox', { name: /Mei/ }).uncheck()
    await again.getByRole('button', { name: 'Submit', exact: true }).click()
    await expect.poll(() => submissionState(id)).toBe('submitted')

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
    const signing = reviewer.getByRole('dialog')
    await expect(signing.getByLabel('Signature meaning')).toHaveValue(
      'reviewed-and-approved',
    )
    await expect(signing.getByText('What you sign')).toHaveCount(0)
    await expect(signing.getByText(/Submitted because/)).toHaveCount(0)
    await expect(signing.getByText(/regulatory compliance/)).toHaveCount(1)
    await reviewer.getByLabel('Signing password').fill(password)
    await reviewer.getByLabel(/Type your name/).fill(signer.user.name)
    await reviewer.getByRole('button', { name: 'Sign', exact: true }).click()
    await expect.poll(() => submissionState(id)).toBe('approved')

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

test('REV-20 a review only the author would give is flagged on the page, taken back, and finished by someone else', async ({
  page,
  browser,
  baseURL,
}) => {
  const password = 'review-journey-signing-password-2026'
  const signer = await createCertifiedSigner(
    page,
    browser,
    baseURL,
    uniqueName('Second reviewer'),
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

    const title = uniqueName('Only me')
    const id = await createExperiment(page, AAV9_PROJECT, title)
    await waitForHydration(page)
    await page.getByRole('button', { name: 'Start experiment' }).click()
    const starting = page.getByRole('dialog')
    if (await starting.count()) {
      await starting.getByRole('button', { name: /^start/i }).click()
    }
    await page.locator('[contenteditable="true"]').first().click()
    await page.keyboard.type('Only the author reviewed this.')

    // The dialog only offers yourself when nobody else can review, which this
    // seeded lab is not. So submit to someone else, then make the author the
    // only reviewer in the database, as it would be in a one-person lab.
    await page
      .getByRole('button', { name: 'Submit for review', exact: true })
      .click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('checkbox', { name: /Mei/ }).check()
    await dialog.getByRole('button', { name: 'Submit', exact: true }).click()
    await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)
    expect(await submissionState(id)).toBe('submitted')
    await withAdminDb((client) =>
      client.query(
        `update api.review_submissions s set assigned_reviewer_user_ids = array[r.created_by_user_id]
         from api.records r where r.id = s.record_id and s.record_id = $1`,
        [id],
      ),
    )

    // The page says why nobody can finish it, and offers to take it back.
    await open(page, `/experiments/${id}/notebook`)
    await expect(
      page.getByText('Waiting for review', { exact: true }),
    ).toBeVisible()
    await expect(
      page.getByText(/someone other than you has to sign this/),
    ).toBeVisible()
    await page
      .getByRole('button', { name: 'Withdraw', exact: true })
      .first()
      .click()
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: /^Withdraw/ })
      .click()
    await expect.poll(() => submissionState(id)).toBe('withdrawn')

    // Submit again with the other person, who approves and signs.
    await open(page, `/experiments/${id}/notebook`)
    await page
      .getByRole('button', { name: 'Submit for review', exact: true })
      .click()
    const again = page.getByRole('dialog')
    await again
      .getByRole('checkbox', { name: new RegExp(signer.user.name) })
      .check()
    for (const other of await again
      .getByRole('checkbox', { name: /^You|Mei/ })
      .all()) {
      if (await other.isChecked()) await other.uncheck()
    }
    await expect(
      again.getByText(/someone other than you has to sign/),
    ).toHaveCount(0)
    await again.getByRole('button', { name: 'Submit', exact: true }).click()
    await expect.poll(() => submissionState(id)).toBe('submitted')

    const reviewer = signer.page
    await open(reviewer, '/inbox')
    await reviewer.getByText(title).first().click()
    await expect(reviewer).toHaveURL(/\/review\/[0-9a-f-]{36}/)
    await reviewer
      .getByRole('button', { name: 'Approve and sign', exact: true })
      .click()
    await reviewer.getByLabel('Signing password').fill(password)
    await reviewer.getByLabel(/Type your name/).fill(signer.user.name)
    await reviewer.getByRole('button', { name: 'Sign', exact: true }).click()
    await expect.poll(() => submissionState(id)).toBe('approved')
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

  await signIn(page)
  await open(page, `/experiments/${id}/notebook`)
  await expect(
    page.getByText(/returned|changes requested/i).first(),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Read the comments' }).click()
  await expect(page.getByText('Titre tripled at 72 h.')).toBeVisible()
  await expect(page.getByText(/no longer active/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Resolve thread' }).click()
  await open(page, `/experiments/${id}/notebook`)
  await page
    .getByRole('button', { name: /^Resubmit/ })
    .first()
    .click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Submit', exact: true })
    .click()
  await expect.poll(() => submissionState(id)).toBe('submitted')
  await expect(page.getByText('Round 2').first()).toBeVisible()
  await expect(page.getByText('in_progress')).toHaveCount(0)
})

test('REV-18 the reviewer rejects, and the author sees that it was rejected and why', async ({
  page,
}) => {
  await signIn(page)
  const title = uniqueName('Reject me')
  const id = await submitFor(page, title)
  await signInAsDesignUser(page, MEI)
  await open(page, '/inbox')
  await page.getByText(title).first().click()
  const bar = page.getByRole('region', { name: 'Review', exact: true })
  await expect(
    bar.getByRole('button', { name: /^Request changes/ }),
  ).toBeVisible({ timeout: 30_000 })
  await bar.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: 'Reject for good' }).click()
  const confirm = page.getByRole('alertdialog')
  await expect(confirm.getByText(/audit trail/)).toHaveCount(0)
  await confirm.getByRole('textbox').fill('Wrong assay for this question.')
  await confirm.getByRole('button', { name: 'Reject for good' }).click()
  await expect.poll(() => submissionState(id)).toBe('rejected')

  await signIn(page)
  await open(page, `/experiments/${id}/notebook`)
  const banner = page.getByRole('status', { name: 'Rejected' })
  await expect(banner).toBeVisible()
  await expect(banner).toContainText('Mei')
  await expect(banner).toContainText('Wrong assay for this question')
  await expect(banner).not.toContainText('..')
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
