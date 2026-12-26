import { readFile } from 'node:fs/promises'

import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import { PHONE } from '../phone/phone'
import { open, signIn, uniqueName, withAdminDb } from './helpers'

test.setTimeout(90_000)
test.use({ viewport: { width: 1440, height: 1000 } })

const document = (page: Page) => page.getByRole('article')

/** What the database holds for a report, in the order the page shows it. */
async function stored(recordId: string) {
  return withAdminDb(async (client) => {
    const { rows } = await client.query<{
      title: string
      description: string | null
      source_type: string
      content_type: string | null
      compared: number | null
    }>(
      `SELECT s.title, s.description, s.source_type,
              s.content->>'type' AS content_type,
              jsonb_array_length(s.frozen_payload #> '{comparison,rows}') AS compared
         FROM api.report_sections s
         JOIN api.report_definitions d ON d.id = s.report_id
        WHERE d.record_id = $1 ORDER BY s.position`,
      [recordId],
    )

    return rows
  })
}

const titles = async (recordId: string) =>
  (await stored(recordId)).map((section) => section.title)

const idOf = (page: Page) => new URL(page.url()).pathname.split('/')[2] ?? ''

async function download(page: Page, format: string) {
  await page.getByRole('button', { name: /^Download/ }).click()
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 60_000 }),
    page.getByRole('menuitem', { name: format }).click(),
  ])

  expect(await file.failure()).toBeNull()

  return readFile(await file.path())
}

test('REP-01 a person writes a report, puts results in it, downloads it and sends it for review', async ({
  page,
}) => {
  await signIn(page)
  await open(page, '/reports?new=true')

  const title = uniqueName('Loads for transfer')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Title/).fill(title)
  await dialog
    .getByRole('button', { name: /project/i })
    .first()
    .click()
  await page.getByRole('option', { name: /AAV9 process transfer/ }).click()
  await dialog.getByRole('button', { name: 'Create report' }).click()
  await expect(page).toHaveURL(/\/reports\/[0-9a-f-]{36}/)
  const report = idOf(page)

  // The title is in the header, once, and nowhere in the document.
  await expect(page.getByLabel('Report title')).toHaveValue(title)
  await expect(document(page).getByText(title)).toHaveCount(0)

  // Write in the notebook's editor, with its / menu.
  await document(page).getByRole('button', { name: 'Start writing' }).click()
  await expect(document(page).locator('[contenteditable=true]')).toBeFocused()
  await page.keyboard.type('/head')
  await page.getByRole('option', { name: /^Heading/ }).click()
  await page.keyboard.type('Why we ran it')
  await page.keyboard.press('Enter')
  await page.keyboard.type('We wanted the best flux.')
  await expect
    .poll(() => stored(report))
    .toMatchObject([
      { title: 'Why we ran it', content_type: 'rich_text' },
      {
        title: '',
        description: 'We wanted the best flux.',
        content_type: 'rich_text',
      },
    ])

  // Add a submitted result from the panel beside the page.
  await page.getByRole('searchbox', { name: 'Search results' }).fill('EXP-2002')
  await page.getByRole('button', { name: 'Add Best flux' }).click()
  await expect(document(page)).toContainText('39.1')
  await expect(
    document(page).getByRole('link', { name: 'EXP-2002' }),
  ).toBeVisible()

  // Compare experiments, above the result, from the notebook's add menu.
  await document(page)
    .getByRole('button', { name: 'Insert block after Text' })
    .nth(1)
    .click({ force: true })
  await page.getByRole('option', { name: /^Comparison of experiments/ }).click()
  await page.getByRole('option', { name: /EXP-2001/ }).click()
  await page.getByRole('option', { name: /EXP-2002/ }).click()
  await page.getByRole('button', { name: 'Add 2' }).click()
  const compared = document(page).getByRole('table', {
    name: 'Results compared',
  })
  await expect(compared.getByRole('row')).toHaveCount(3)
  await expect(compared).toContainText('39.1 LMH')
  await expect
    .poll(() => stored(report))
    .toMatchObject([
      { title: 'Why we ran it' },
      { title: '' },
      { title: 'Results compared', source_type: 'comparison', compared: 2 },
      { title: 'Best flux' },
    ])

  // Take a block out from its menu, and put it back where it was.
  await compared.hover()
  await document(page)
    .getByRole('button', { name: 'Block actions' })
    .nth(2)
    .click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Delete' })
    .click()
  await expect
    .poll(() => titles(report))
    .toEqual(['Why we ran it', '', 'Best flux'])
  await document(page).getByRole('button', { name: 'Undo' }).click()
  await expect
    .poll(() => titles(report))
    .toEqual(['Why we ran it', '', 'Results compared', 'Best flux'])
  await expect(compared).toBeVisible()

  // The files hold what the page shows.
  const word = strFromU8(
    unzipSync(new Uint8Array(await download(page, 'Word document')))[
      'word/document.xml'
    ],
  )

  for (const words of [
    'We wanted the best flux.',
    'Feed titre check at 2 L',
    '39.1 LMH',
  ])
    expect(word).toContain(words)
  const pdf = await download(page, 'PDF')
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-')

  // Both came from one saved copy, because nothing changed in between.
  await page.getByRole('tab', { name: 'Properties' }).click()
  await expect(page.getByText('Saved copies')).toBeVisible()
  const copies = await withAdminDb((client) =>
    client.query(
      `SELECT 1 FROM api.report_generations g
         JOIN api.report_definitions d ON d.id = g.report_id
        WHERE d.record_id = $1`,
      [report],
    ),
  )
  expect(copies.rows).toHaveLength(1)

  await page.getByRole('button', { name: 'Submit for review' }).click()
  await expect(page.getByText('In review').first()).toBeVisible()
})

test('REP-02 experiments picked in the list become a report that compares them', async ({
  page,
}) => {
  await signIn(page)
  await open(page, '/experiments?q=EXP-200&tab=all&older=true')

  for (const id of ['EXP-2001', 'EXP-2002', 'EXP-2003'])
    await page
      .getByRole('row')
      .filter({ hasText: id })
      .click({ modifiers: ['Control'] })
  await page.getByRole('button', { name: 'Make a report' }).click()

  const title = uniqueName('Downstream loads')
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('EXP-2003')
  await dialog.getByLabel(/^Title/).fill(title)
  await dialog.getByRole('button', { name: 'Create report' }).click()
  await expect(page).toHaveURL(/\/reports\/[0-9a-f-]{36}/)

  const compared = document(page).getByRole('table', {
    name: 'Results compared',
  })
  await expect(compared.getByRole('row')).toHaveCount(4)
  await expect(compared).toContainText('77.5 %')
  await expect(
    document(page).getByRole('table', { name: 'Feed titre check at 2 L' }),
  ).toBeVisible()
  await expect
    .poll(async () => (await titles(idOf(page))).slice(0, 2))
    .toEqual(['Summary', 'Results compared'])
})

/** An experiment submitted with a chart, which the seeded ones don't have. */
async function submitChart(identifier: string): Promise<void> {
  // A person sees a chart only when they can see the dataset it came from.
  const datasetId = await withAdminDb(async (client) => {
    const { rows } = await client.query<{ id: string }>(
      `SELECT d.id FROM api.datasets d
         JOIN api.records r ON r.project_id = d.primary_project_id
        WHERE r.identifier = 'EXP-2001' LIMIT 1`,
    )

    return rows[0]?.id
  })

  const points = [
    { x: 0, y: 7.2 },
    { x: 7, y: 6.4 },
  ]
  const none = { color: null, size: null, facet: null, series: null }

  const chart = {
    id: 'chart',
    type: 'chart',
    order: 0,
    payload: {
      title: 'Titre over time',
      spec: {
        specVersion: 1,
        type: 'line',
        datasets: [{ datasetId }],
        fields: { x: { fieldId: 'c1' }, y: { fieldId: 'c2' }, ...none },
        filters: [],
        transformations: [],
        typeParams: {},
        display: {
          axes: {
            x: { label: 'Time', scale: 'linear', unit: 'd' },
            y: { label: 'Titre', scale: 'linear', unit: '' },
          },
          series: [],
          legend: { visible: true },
        },
        overlays: { errorBars: null },
      },
      frozen: {
        revisionId: null,
        frozenAt: '2026-07-14T10:00:00Z',
        frozenByUserId: 'u1',
        datasetProvenance: [],
        data: {
          columns: [
            { fieldId: 'c1', label: 'Time', logicalType: 'decimal' },
            { fieldId: 'c2', label: 'Titre', logicalType: 'decimal' },
          ],
          rows: [],
          series: [
            {
              identifier: 'Titre',
              label: 'Titre',
              color: '#2563eb',
              points: points.map((at) => ({ ...at, yError: null, label: '' })),
            },
          ],
        },
      },
    },
  }

  await withAdminDb((client) =>
    client.query(
      `WITH made AS (
         INSERT INTO api.records (workspace_id, project_id, kind, identifier, title, created_by_user_id)
         SELECT workspace_id, project_id, kind, $1, 'Titre by day', created_by_user_id
           FROM api.records WHERE identifier = 'EXP-2001'
         RETURNING id, workspace_id, created_by_user_id)
       INSERT INTO api.revisions (record_id, workspace_id, structure_version, metadata_version, metadata_snapshot, block_snapshot, reason, created_by_user_id)
       SELECT id, workspace_id, 1, 1, '{}', $2, 'submit', created_by_user_id FROM made`,
      [identifier, JSON.stringify([chart])],
    ),
  )
}

test('REP-03 a chart is on the page and is a picture in the Word file', async ({
  page,
}) => {
  const identifier = `EXP-C${Date.now()}`

  await submitChart(identifier)
  await signIn(page)
  await open(page, `/experiments?q=${identifier}&tab=all&older=true`)
  await page
    .getByRole('row')
    .filter({ hasText: identifier })
    .click({ modifiers: ['Control'] })
  await page.getByRole('button', { name: 'Make a report' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel(/^Title/).fill(uniqueName('Titre report'))
  await dialog.getByRole('button', { name: 'Create report' }).click()
  await expect(page).toHaveURL(/\/reports\/[0-9a-f-]{36}/)

  const section = document(page)
  await expect(
    section.getByRole('group', { name: /^line chart/ }),
  ).toBeVisible()
  await expect(section).toContainText('Figure 1')
  await expect(section.getByText('Snapshot', { exact: true })).toHaveCount(0)

  const files = unzipSync(new Uint8Array(await download(page, 'Word document')))
  const [picture] = Object.entries(files).filter(([name]) =>
    /^word\/media\/.+\.png$/.test(name),
  )

  // Blank axes and no letters would be a few kilobytes.
  expect(picture?.[1].length ?? 0).toBeGreaterThan(10_000)
})

test.describe('on a phone', () => {
  test.use({ ...PHONE })

  test('REP-04 a result goes into the report from the button that stays in view', async ({
    page,
  }) => {
    await signIn(page)
    // A quick tap on the button lands here before the list has loaded.
    await open(page, '/reports?new=true')

    const dialog = page.getByRole('dialog', { name: 'New report' })
    await expect(dialog).toHaveCount(1)
    await dialog.getByLabel(/^Title/).fill(uniqueName('Flux on the go'))
    await dialog
      .getByRole('button', { name: /project/i })
      .first()
      .click()
    await page.getByRole('option', { name: /AAV9 process transfer/ }).click()
    await dialog.getByRole('button', { name: 'Create report' }).click()
    await expect(page).toHaveURL(/\/reports\/[0-9a-f-]{36}/)

    await page.getByRole('button', { name: 'Add results' }).click()
    const panel = page.getByRole('dialog', { name: 'Results and details' })
    await panel.getByRole('searchbox').fill('EXP-2002')
    await panel.getByRole('button', { name: 'Add Best flux' }).click()
    await expect
      .poll(() => titles(idOf(page)), { timeout: 15_000 })
      .toEqual(['Best flux'])
    await panel.getByRole('button', { name: 'Close' }).click()

    await expect(document(page)).toContainText('39.1')
    await expect(
      page.getByRole('button', { name: 'Add results' }),
    ).toBeVisible()
  })
})
