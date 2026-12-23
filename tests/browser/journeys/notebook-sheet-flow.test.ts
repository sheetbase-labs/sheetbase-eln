import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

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

const AAV9_PROJECT = '/projects/00000000-0000-4000-8000-000000000320'

test.setTimeout(300_000)
test.use({ viewport: { width: 1440, height: 1300 } })

interface StoredSheet {
  fields: Array<{
    label: string
    logicalType: string
    unit: string | null
  }>
  values: Array<unknown>
  calculations: number
}

/** What the notebook's sheet holds in the database, not what the grid shows. */
async function storedSheet(recordId: string): Promise<StoredSheet> {
  return withAdminDb(async (client) => {
    const found = await client.query<{ state: StoredSheetState }>(
      `select i.state
         from api.sheet_instances i
        where i.notebook_record_id = $1
        order by i.created_at desc limit 1`,
      [recordId],
    )
    const state = found.rows[0]?.state

    if (!state) return { fields: [], values: [], calculations: 0 }

    const first = state.localFields[0]?.fieldId

    return {
      fields: state.localFields.map((field) => ({
        label: field.label,
        logicalType: field.logicalType,
        unit: field.quantity?.storageUnit ?? null,
      })),
      values: Object.values(state.localValues).map((row) =>
        first ? (row[first] ?? null) : null,
      ),
      calculations: state.instanceCalculations?.length ?? 0,
    }
  })
}

interface StoredSheetState {
  localFields: Array<{
    fieldId: string
    label: string
    logicalType: string
    quantity: { storageUnit: string } | null
  }>
  localValues: Record<string, Record<string, unknown>>
  instanceCalculations?: unknown[]
}

async function submissionState(recordId: string): Promise<string> {
  return withAdminDb(async (client) => {
    const found = await client.query<{ state: string }>(
      'select state from api.review_submissions where record_id = $1 order by created_at desc limit 1',
      [recordId],
    )

    return found.rows[0]?.state ?? 'none'
  })
}

test('SHT-FLOW a plain notebook sheet keeps typed numbers, takes a unit, calculates, charts and goes through review', async ({
  page,
  browser,
  baseURL,
}) => {
  const password = 'sheet-flow-signing-password-2026'
  const signer = await createCertifiedSigner(
    page,
    browser,
    baseURL,
    uniqueName('Sheet reviewer'),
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

    // 1. A notebook with a plain sheet (no sheet layout behind it).
    const title = uniqueName('Sheet flow')
    const id = await createExperiment(page, AAV9_PROJECT, title)

    await waitForHydration(page)
    await page.getByRole('button', { name: 'Start experiment' }).click()
    const starting = page.getByRole('dialog')

    if (await starting.count()) {
      await starting.getByRole('button', { name: /^start/i }).click()
    }
    await page.locator('[contenteditable="true"]').first().click()
    await page.keyboard.type('Titre doubled at 72 h.')
    await page
      .getByRole('button', { name: /^Insert block after/ })
      .first()
      .click()
    await page.getByRole('combobox', { name: /Insert block/ }).fill('Sheet')
    await page
      .getByRole('option', { name: /^Sheet\b/ })
      .first()
      .click()
    await expect(
      page.getByText('Sheet 1', { exact: true }).first(),
    ).toBeVisible()

    // 2. Numbers typed with a trailing zero stay as typed.
    for (const typed of ['1.0', '5.0', '9.0']) {
      await page.getByText('New run — type a condition or paste rows').click()
      await page.keyboard.type(typed)
      await page.keyboard.press('Enter')
    }
    await expect
      .poll(async () => (await storedSheet(id)).values)
      .toEqual(['1.0', '5.0', '9.0'])

    // 3. The column menu sets its type and unit; the values keep their text.
    await page
      .getByRole('columnheader', { name: /Column 1/ })
      .click({ button: 'right' })
    await page.getByText('Type and unit…').click()
    const typing = page.getByRole('dialog')

    await typing.getByLabel('Type').selectOption('decimal')
    await typing.locator('input').last().fill('IU/mL')
    await typing.getByRole('button', { name: 'Save' }).click()
    await expect
      .poll(async () => (await storedSheet(id)).fields[0])
      .toMatchObject({ logicalType: 'decimal', unit: 'IU/mL' })
    expect((await storedSheet(id)).values).toEqual(['1.0', '5.0', '9.0'])
    await expect(
      page.getByRole('gridcell', { name: /^1\.0\s*IU\/mL/ }),
    ).toBeVisible()

    // 4. A calculated column in a plain sheet fills in.
    await page.getByRole('button', { name: 'More sheet tools' }).click()
    await page.getByRole('menuitem', { name: 'New calculation…' }).click()
    await page.getByLabel('Calculation formula').fill('=A1*2')
    await page.getByLabel('Calculation label').fill('Doubled')
    await page
      .getByRole('button', { name: 'Add calculation', exact: true })
      .click()
    await expect.poll(async () => (await storedSheet(id)).calculations).toBe(1)
    for (const doubled of ['2', '10', '18'])
      await expect(
        page.getByRole('gridcell', {
          name: new RegExp(`^${doubled}\\s*IU/mL`),
        }),
      ).toBeVisible({ timeout: 30_000 })

    // The calculation bar closes once the calculation is added.
    await expect(page.getByLabel('Calculation formula')).toHaveCount(0)

    // A formula that points at another row says plainly that it can't.
    await page.getByRole('button', { name: 'More sheet tools' }).click()
    await page.getByRole('menuitem', { name: 'New calculation…' }).click()
    await page.getByLabel('Calculation formula').fill('=A2*2')
    await page.getByLabel('Calculation label').fill('Next row')
    await page
      .getByRole('button', { name: 'Add calculation', exact: true })
      .click()
    await expect(page.getByText(/reads its own row only/)).toBeVisible()
    expect((await storedSheet(id)).calculations).toBe(1)
    await page.getByLabel('Calculation formula').fill('')
    await page.keyboard.press('Escape')

    // A unit set by mistake is corrected on a column that has values: the
    // numbers keep their text, only the label changes, and the calculated
    // column follows.
    await page
      .getByRole('columnheader', { name: /Column 1/ })
      .click({ button: 'right' })
    await page.getByText('Type and unit…').click()
    const correcting = page.getByRole('dialog')

    await correcting.locator('input').last().fill('mg/mL')
    await expect(correcting.getByText(/not converted/)).toBeVisible()
    await correcting.getByRole('button', { name: 'Save' }).click()
    await expect
      .poll(async () => (await storedSheet(id)).fields[0])
      .toMatchObject({ logicalType: 'decimal', unit: 'mg/mL' })
    expect((await storedSheet(id)).values).toEqual(['1.0', '5.0', '9.0'])
    for (const doubled of ['2', '10', '18'])
      await expect(
        page.getByRole('gridcell', {
          name: new RegExp(`^${doubled}\\s*mg/mL`),
        }),
      ).toBeVisible({ timeout: 30_000 })

    // Show changes lists the unit change: old unit, new unit, who and when.
    await page.getByText('Show changes', { exact: true }).first().click()

    const changes = page.getByRole('region', { name: 'Changes to this sheet' })

    // Newest first: IU/mL became mg/mL, and before that the unit was set.
    const unitRows = changes.getByRole('row').filter({
      hasText: 'Column 1 · unit',
    })

    await expect(unitRows).toHaveCount(2)
    await expect(unitRows.first()).toContainText('IU/mL')
    await expect(unitRows.first()).toContainText('mg/mL')
    await expect(unitRows.first()).toContainText('Gareth P.')
    await expect(unitRows.last()).toContainText('IU/mL')

    // 5. Chart the sheet in the notebook.
    await page.getByRole('button', { name: 'Chart', exact: true }).click()
    await expect(page.getByText('Live', { exact: true }).first()).toBeVisible()

    // 6. Submit it. The checks do not complain about a blank calculation.
    await page
      .getByRole('button', { name: 'Submit for review', exact: true })
      .click()
    const dialog = page.getByRole('dialog')

    await expect(dialog).toBeVisible()
    await expect(dialog.getByText(/calculated column/i)).toHaveCount(0)
    await dialog
      .getByRole('checkbox', { name: new RegExp(signer.user.name) })
      .check()
    const send = dialog.getByRole('button', { name: 'Submit', exact: true })

    await expect(send).toBeEnabled({ timeout: 30_000 })
    await send.click()
    await expect(page).toHaveURL(/\/review\/[0-9a-f-]{36}/)
    await expect.poll(() => submissionState(id)).toBe('submitted')

    // 7. The reviewer opens it. It is not "Revision not found", and the chart
    //    of the sheet is in the reading room.
    const reviewer = signer.page

    await open(reviewer, '/inbox')
    await reviewer.getByText(title).first().click()
    await expect(reviewer).toHaveURL(/\/review\/[0-9a-f-]{36}/)
    const bar = reviewer.getByRole('region', { name: 'Review', exact: true })

    await expect(
      bar.getByRole('button', { name: /^Request changes/ }),
    ).toBeVisible({ timeout: 30_000 })
    await expect(reviewer.getByText('Revision not found')).toHaveCount(0)
    await expect(reviewer.getByText('Titre doubled at 72 h.')).toBeVisible()

    // The frozen table the reviewer signs names the unit.
    await expect(
      reviewer.getByRole('columnheader', { name: 'Column 1 (mg/mL)' }),
    ).toBeVisible()

    // 8. Approve and sign.
    await bar
      .getByRole('button', { name: 'Approve and sign', exact: true })
      .click()
    const signing = reviewer.getByRole('dialog')

    await reviewer.getByLabel('Signing password').fill(password)
    await reviewer.getByLabel(/Type your name/).fill(signer.user.name)
    await signing.getByRole('button', { name: 'Sign', exact: true }).click()
    await expect.poll(() => submissionState(id)).toBe('approved')
  } finally {
    await signer.close()
  }
})
