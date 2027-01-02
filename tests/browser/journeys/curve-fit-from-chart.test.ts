import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createCertifiedSigner,
  open,
  pickRecord,
  signIn,
  createExperiment,
  createProject,
  createUser,
  createWorkspace,
  signInAs,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

/**
 * A chart of a notebook sheet is one click from a fitted curve. The numbers are
 * R's Puromycin data (treated cells), for which `nls(rate ~ Vm * conc / (K +
 * conc))` gives Vm 212.7 and K 0.06412, so the fitted values are checked
 * against a published reference, not against the code that computes them.
 */
test.setTimeout(240_000)
test.use({ viewport: { width: 1280, height: 900 } })

const PUROMYCIN = [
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

/** Pastes the rows into a notebook sheet, charts it and fits Michaelis–Menten. */
async function fitFromSheet(page: Page, rows: string[][]) {
  const user = await createUser('Curve Carla')
  await createWorkspace(user, 'Carla Labs', { setUp: true })
  await signInAs(page, user)

  const projectPath = await createProject(page, uniqueName('Kinetics project'))

  const experimentId = await createExperiment(
    page,
    projectPath,
    uniqueName('Enzyme kinetics'),
  )
  await waitForHydration(page)

  await page.locator('.ProseMirror').first().click()
  await page.keyboard.type('/sheet')
  await page.keyboard.press('Enter')
  await page
    .getByText(/New run/)
    .first()
    .click()
  await pasteFromSpreadsheet(page, rows)
  await expect(page.getByText(/Pasted \d+ rows/)).toBeVisible()

  await expect
    .poll(async () => {
      const stored = await withAdminDb((db) =>
        db.query<{ rows: number }>(
          `select coalesce(sum((select count(*) from jsonb_object_keys(state->'localValues'))), 0)::int as rows
             from api.sheet_instances where notebook_record_id = $1`,
          [experimentId],
        ),
      )

      return stored.rows[0]?.rows
    })
    .toBe(rows.length - 1)

  // Chart the sheet.
  await page.getByRole('button', { name: 'Add text below' }).click()
  await expect(
    page.getByRole('textbox', { name: 'Text content' }),
  ).toBeFocused()
  await page.keyboard.type('/chart')
  await page.getByRole('option', { name: /Chart a sheet/ }).click()
  const source = page.getByLabel('Dataset', { exact: true })
  await expect(source).toBeVisible({ timeout: 30_000 })

  const sheetOption = page
    .getByRole('dialog')
    .last()
    .getByRole('option', { name: /Sheet:/ })
    .first()

  await expect(async () => {
    if (!(await sheetOption.isVisible())) await source.click({ timeout: 3_000 })
    await sheetOption.click({ timeout: 3_000 })
  }).toPass({ timeout: 60_000 })

  await page.getByLabel('Chart title').fill('Rate by concentration')
  await page.getByLabel('Chart title').blur()

  // One click from the chart: pick the model.
  await page.getByRole('button', { name: 'Fit a curve to this chart' }).click()
  await page.getByRole('menuitem', { name: 'Michaelis–Menten' }).click()

  // The curve is saved over the chart's own sheet, x and y.
  await expect
    .poll(
      async () => {
        const saved = await withAdminDb((db) =>
          db.query<{
            kind: string
            model: string
            source: string | null
            dose: string
            response: string
          }>(
            `select definition->>'kind' as kind,
                    definition->>'model' as model,
                    definition->'datasets'->0->>'sourceKind' as source,
                    definition->'dose'->>'fieldId' as dose,
                    definition->'response'->>'fieldId' as response
               from api.analysis_definitions
              where name like 'Rate by concentration%'`,
          ),
        )

        return saved.rows[0] ?? null
      },
      { timeout: 30_000 },
    )
    .toMatchObject({
      kind: 'curve',
      model: 'michaelis_menten',
      source: 'sheet',
    })

  // An analysis block appears below the chart, holding that definition.
  await expect
    .poll(
      async () => {
        const blocks = await withAdminDb((db) =>
          db.query<{ n: number }>(
            `select count(*)::int as n
               from api.blocks b
               join api.analysis_definitions d on d.id::text = b.payload->>'definitionId'
              where b.record_id = $1 and b.type = 'analysis'`,
            [experimentId],
          ),
        )

        return blocks.rows[0]?.n
      },
      { timeout: 30_000 },
    )
    .toBe(1)

  // Leaving the new block shows what it computes from the sheet's rows.
  await page.getByRole('heading', { name: 'Sheet 1' }).click()
}

test('CURVE-01 a notebook sheet chart becomes a Michaelis–Menten fit in one click', async ({
  page,
}) => {
  await fitFromSheet(page, PUROMYCIN)

  // The fit the person sees matches R: Vmax 212.7 and Km 0.06412.
  const result = page
    .locator('[id^="block-"]')
    .filter({ hasText: 'Half-saturation' })
    .last()

  await expect(result).toContainText(/212\.7/, { timeout: 60_000 })
  await expect(result).toContainText(/0\.0641/)
  await expect(page.getByRole('link', { name: 'Open dataset' })).toHaveCount(0)
})

test('CURVE-03 a result at a limit is counted like the chart and the fit says so', async ({
  page,
}) => {
  const withLimit = PUROMYCIN.map((row, index) =>
    index === 12 ? [row[0], '<250'] : row,
  )

  await fitFromSheet(page, withLimit)

  // "<250" counts at half the limit, as in the chart, and the block says so.
  const result = page
    .locator('[id^="block-"]')
    .filter({ hasText: 'Half-saturation' })
    .last()

  await expect(result).toContainText(
    '1 of 12 Rate results is at a limit, counted at half the limit',
    { timeout: 60_000 },
  )
})

const AAV9_PROJECT = '/projects/00000000-0000-4000-8000-000000000320'

async function submissionState(recordId: string): Promise<string> {
  return withAdminDb(async (client) => {
    const found = await client.query<{ state: string }>(
      'select state from api.review_submissions where record_id = $1 order by created_at desc limit 1',
      [recordId],
    )

    return found.rows[0]?.state ?? 'none'
  })
}

test('CURVE-02 a notebook with a fitted curve is submitted, read and approved', async ({
  page,
  browser,
  baseURL,
}) => {
  const password = 'curve-fit-signing-password-2026'

  const signer = await createCertifiedSigner(
    page,
    browser,
    baseURL,
    uniqueName('Curve reviewer'),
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

    const title = uniqueName('Fit review')
    const id = await createExperiment(page, AAV9_PROJECT, title)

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
    await page.getByText('New run — type a condition or paste rows').click()
    await pasteFromSpreadsheet(page, PUROMYCIN)
    await expect(page.getByText(/Pasted 12 rows/)).toBeVisible()

    // Chart the sheet, then one click to a fit.
    await page.getByRole('button', { name: 'Chart', exact: true }).click()
    await expect(page.getByText('Live', { exact: true }).first()).toBeVisible()
    await page
      .getByRole('button', { name: 'Fit a curve to this chart' })
      .click()
    await page.getByRole('menuitem', { name: 'Michaelis–Menten' }).click()
    await expect(
      page.getByRole('group', { name: /^Analysis block/ }),
    ).toBeVisible({ timeout: 30_000 })

    // Submit. The fit reads a sheet, which cannot be frozen as a dataset
    // snapshot, so the review shows the frozen sheet and names the fit.
    await page
      .getByRole('button', { name: 'Submit for review', exact: true })
      .click()
    const dialog = page.getByRole('dialog')

    await dialog
      .getByRole('checkbox', { name: new RegExp(signer.user.name) })
      .check()
    const send = dialog.getByRole('button', { name: 'Submit', exact: true })

    await expect(send).toBeEnabled({ timeout: 30_000 })
    await send.click()
    await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)
    await expect.poll(() => submissionState(id)).toBe('submitted')

    // While it waits for review the author's own page is read-only and shows
    // the stored numbers, the same as the review will.
    await open(page, `/experiments/${id}/notebook`)
    await expect(page.getByText(/Numbers recorded at submission/)).toBeVisible({
      timeout: 30_000,
    })

    const reviewer = signer.page

    await open(reviewer, '/inbox')
    await reviewer.getByText(title).first().click()
    await expect(reviewer).toHaveURL(/\/review\/[0-9a-f-]{36}/)
    const bar = reviewer.getByRole('region', { name: 'Review', exact: true })

    await expect(
      bar.getByRole('button', { name: /^Request changes/ }),
    ).toBeVisible({ timeout: 30_000 })
    await expect(reviewer.getByText('Revision not found')).toHaveCount(0)
    await expect(
      reviewer.getByRole('region', { name: 'Frozen sheet evidence' }),
    ).toBeVisible()
    await expect(
      reviewer.getByRole('region', { name: /Michaelis Menten fit/ }),
    ).toBeVisible()

    // The numbers are worked out from the frozen sheet, so the reviewer sees
    // the model, both fitted values and their errors, not only the fit's name.
    const frozenFit = reviewer.getByRole('region', {
      name: 'Analysis of the frozen sheet',
    })

    await expect(frozenFit).toContainText('Michaelis–Menten curve')
    await expect(frozenFit).toContainText('212.7')
    await expect(frozenFit).toContainText('0.0641')
    await expect(frozenFit).toContainText('6.947')
    await expect(frozenFit).toContainText('0.008281')
    await expect(frozenFit).toContainText('Numbers recorded at submission')

    // The server wrote them once, at submission, and they are not editable.
    const recorded = await withAdminDb((db) =>
      db.query<{ status: string; late: boolean }>(
        `select r.status, r.added_after_submission as late
           from api.revision_analysis_results r
           join api.revisions v on v.id = r.revision_id
          where v.record_id = $1`,
        [id],
      ),
    )

    expect(recorded.rows).toHaveLength(1)
    expect(recorded.rows[0]).toMatchObject({ status: 'computed', late: false })

    await bar
      .getByRole('button', { name: 'Approve and sign', exact: true })
      .click()
    const signing = reviewer.getByRole('dialog')

    await reviewer.getByLabel('Signing password').fill(password)
    await reviewer.getByLabel(/Type your name/).fill(signer.user.name)
    await signing.getByRole('button', { name: 'Sign', exact: true }).click()
    await expect.poll(() => submissionState(id)).toBe('approved')

    // The notebook itself, now submitted and signed, shows the stored numbers
    // the reviewer signed, not a fresh fit.
    await open(page, `/experiments/${id}/notebook`)
    await expect(page.getByText(/Numbers recorded at submission/)).toBeVisible({
      timeout: 30_000,
    })
    await expect(
      page.getByText('y = 212.684·x / (0.0641213 + x)').first(),
    ).toBeVisible()

    // A signed experiment can't be archived, so its menu doesn't offer it.
    await page.getByRole('button', { name: 'More experiment actions' }).click()
    await expect(
      page.getByRole('menuitem', { name: 'Save as template' }),
    ).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Archive' })).toHaveCount(0)
    await page.keyboard.press('Escape')

    // Archiving it from the list leaves it where it is and says why.
    await open(page, '/experiments?tab=all')
    await page
      .getByRole('searchbox', { name: 'Search experiments' })
      .fill(title)
    const row = page.getByRole('row', { name: new RegExp(title) })

    await expect(row).toHaveCount(1)
    await row.getByText('Approved').click({ modifiers: ['ControlOrMeta'] })
    await expect(row.getByRole('checkbox')).toBeChecked()
    await page.getByRole('button', { name: 'Archive', exact: true }).click()
    await page.getByRole('button', { name: 'Archive 1 record' }).click()
    await expect(page.getByText(/It is signed and locked/)).toBeVisible()
    await expect(row).toHaveCount(1)
  } finally {
    await signer.close()
  }
})
