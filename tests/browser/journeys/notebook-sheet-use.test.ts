import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  createProject,
  createUser,
  createWorkspace,
  open,
  signInAs,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

/**
 * A scientist on a notebook with a sheet: the chart action is on the sheet
 * itself, the "use this sheet" panel speaks plainly, the side panel has no
 * stray column or sideways scroll, and a person who may not edit the project
 * is not offered editing that the server would refuse.
 */
test.setTimeout(240_000)
test.use({ viewport: { width: 1360, height: 900 } })

const RESULTS = [
  ['Sample', 'Titre', 'Viability'],
  ['A', '1.2', '95'],
  ['B', '2.4', '93'],
  ['C', '3.1', '90'],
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

test('NB-USE-01 charting is on the sheet, the use panel is plain, the side panel does not scroll sideways, and a viewer cannot edit', async ({
  page,
  browser,
}) => {
  const founder = await createUser('Sheet Sam')
  const viewer = await createUser('Viewer Vic')
  const workspaceId = await createWorkspace(founder, 'Sam Labs', {
    setUp: true,
  })
  await withAdminDb((db) =>
    db.query(
      `insert into api.workspace_memberships(workspace_id, user_id, role)
       values ($1, $2, 'member')`,
      [workspaceId, viewer.id],
    ),
  )
  await signInAs(page, founder)

  const projectPath = await createProject(page, uniqueName('Use project'))
  const projectId = projectPath.split('/').pop() ?? ''
  const experimentId = await createExperiment(
    page,
    projectPath,
    uniqueName('Use sheet'),
  )
  await waitForHydration(page)

  await page.locator('.ProseMirror').first().click()
  await page.keyboard.type('/sheet')
  await page.keyboard.press('Enter')
  await page
    .getByText(/New run/)
    .first()
    .click()
  await pasteFromSpreadsheet(page, RESULTS)
  await expect(page.getByText(/Pasted 3 rows/)).toBeVisible()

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
    .toBe(3)

  // 1. Charting is a button on the sheet, not a menu item to hunt for.
  const toolbar = page.getByRole('toolbar', { name: /sheet/i }).first()
  await toolbar.getByRole('button', { name: 'Chart', exact: true }).click()

  await expect
    .poll(
      async () => {
        const stored = await withAdminDb((db) =>
          db.query<{ kind: string | null }>(
            `select payload->'spec'->'datasets'->0->>'sourceKind' as kind
               from api.blocks where record_id = $1 and type = 'chart'`,
            [experimentId],
          ),
        )

        return stored.rows[0]?.kind ?? null
      },
      { timeout: 30_000 },
    )
    .toBe('sheet')

  // 1b. The default sheet is the table and its status line, nothing else, and
  // its columns share the width instead of scrolling sideways.
  await expect(page.getByRole('switch', { name: 'Show changes' })).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Details' })).toHaveCount(0)
  await expect(
    page.getByRole('complementary', { name: 'What this sheet is made of' }),
  ).toHaveCount(0)
  await expect(page.getByText('Reason for change')).toHaveCount(0)
  await expect(page.getByText('Link data and reuse')).toHaveCount(0)
  await expect(page.locator('[data-sheet-use-panel]')).toHaveCount(0)
  const sideways = await page
    .getByRole('grid')
    .first()
    .evaluate((grid) => {
      let node: HTMLElement | null = grid as HTMLElement
      let widest = 0
      while (node && node.getAttribute('role') !== 'toolbar') {
        widest = Math.max(widest, node.scrollWidth - node.clientWidth)
        node = node.parentElement
        if (node?.tagName === 'MAIN') break
      }

      return widest
    })
  expect(sideways).toBeLessThanOrEqual(3)

  // 2. The panel says what a scientist can do, with one action each, and none
  // of the old layout vocabulary.
  await page.getByRole('button', { name: 'More sheet tools' }).click()
  await page
    .getByRole('menuitem', { name: 'Reuse or link this sheet…' })
    .click()
  const panel = page.locator('[data-sheet-use-panel]')
  await expect(panel).toContainText('What do you want to do with this sheet?')
  await expect(panel.getByRole('button', { name: 'Chart' })).toBeVisible()
  await expect(
    panel.getByRole('button', { name: 'Save as dataset' }),
  ).toBeVisible()
  await expect(
    panel.getByRole('button', { name: 'Save as template' }),
  ).toBeVisible()
  for (const jargon of [
    'Layout key',
    'Extract draft',
    'Apply adoption',
    'Bind a dataset',
  ])
    await expect(page.getByText(jargon)).toHaveCount(0)

  // Details is in the sheet's More menu; it opens the "Made of" panel, which
  // sits under a narrow sheet rather than squeezing the columns.
  await page.getByRole('button', { name: 'More sheet tools' }).click()
  await page.getByRole('menuitem', { name: 'Details' }).click()
  const grid = page.getByRole('grid').first()
  const aside = page.getByRole('complementary', {
    name: 'What this sheet is made of',
  })
  await expect(aside).toBeVisible()
  const gridBox = await grid.boundingBox()
  const asideBox = await aside.boundingBox()
  expect(asideBox?.y ?? 0).toBeGreaterThan(gridBox?.y ?? 0)
  await expect(aside).toContainText('This experiment')
  await expect(aside).toContainText('Sample, Titre, Viability')
  await expect(
    aside.getByRole('button', { name: 'Add to dataset…' }),
  ).toBeVisible()
  await expect(aside).toContainText('The sheet’s own rows')

  // 3. The first other name is added from the experiment's menu; the side panel
  // then lists it and never scrolls sideways.
  const aliases = page.locator('[data-record-aliases]')
  await expect(aliases).toHaveCount(0)

  const otherName = uniqueName('Supplier code, first delivery of the season')

  await page.getByRole('button', { name: 'More experiment actions' }).click()
  await page.getByRole('menuitem', { name: 'Add another name' }).click()
  await page.getByPlaceholder('Supplier code, old ID…').fill(otherName)
  await page.keyboard.press('Enter')
  await expect(aliases).toContainText(otherName)

  const overflow = await aliases.evaluate((el) => {
    let node: HTMLElement | null = el.parentElement
    const found: number[] = []
    while (node) {
      if (getComputedStyle(node).overflowY === 'auto')
        found.push(node.scrollWidth - node.clientWidth)
      node = node.parentElement
    }

    return Math.max(0, ...found)
  })
  expect(overflow).toBeLessThanOrEqual(1)
  await expect(page.getByText('Linked both ways')).toHaveCount(0)

  // 4. A viewer on the project sees the notebook but is offered no editing.
  await withAdminDb(async (db) => {
    await db.query(
      `insert into api.project_access(workspace_id, project_id, user_id, access_level, can_view, can_edit, can_review, can_manage, granted_by_user_id)
       values ($1, $2, $3, 'viewer', true, false, false, false, $4)`,
      [workspaceId, projectId, viewer.id, founder.id],
    )
    await db.query(
      `update api.records set status = 'in_progress' where id = $1`,
      [experimentId],
    )
  })
  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:3100',
    viewport: { width: 1360, height: 900 },
  })
  const reader = await context.newPage()
  await signInAs(reader, viewer)
  await open(reader, `/experiments/${experimentId}/notebook`)
  await expect(reader.getByRole('grid').first()).toBeVisible({
    timeout: 30_000,
  })
  await expect(reader.locator('[data-no-edit-access]')).toContainText(
    'You can read this notebook but not change it',
  )
  await expect(
    reader.getByRole('button', { name: 'Add text below' }),
  ).toHaveCount(0)
  await expect(
    reader.getByRole('button', { name: 'Chart', exact: true }),
  ).toHaveCount(0)

  // 5. The same sheet on its own page: read only for the viewer, by pointer,
  // menu and keyboard, and still editable for the founder.
  const sheetId = await withAdminDb(async (db) => {
    const { rows } = await db.query<{ id: string }>(
      'select id from api.sheet_instances where notebook_record_id = $1',
      [experimentId],
    )

    return rows[0].id
  })

  const storedSheet = () =>
    withAdminDb(async (db) => {
      const { rows } = await db.query<{ state: string; revision: string }>(
        'select state::text, revision::text from api.sheet_instances where id = $1',
        [sheetId],
      )

      return rows[0]
    })

  const untouched = await storedSheet()
  const writes: string[] = []
  reader.on('request', (request) => {
    if (/rpc\/(mutate|update)_sheet/.test(request.url()))
      writes.push(request.url())
  })

  await open(reader, `/sheets/${sheetId}`)
  await expect(reader.getByText('Read-only', { exact: true })).toBeVisible()
  await expect(reader.getByText(/^New run/)).toHaveCount(0)
  await reader.getByRole('button', { name: 'More sheet tools' }).click()
  await expect(reader.getByRole('menuitem').first()).toBeVisible()
  for (const tool of [/^Add row/, 'New column…', 'Paste data…'])
    await expect(reader.getByRole('menuitem', { name: tool })).toHaveCount(0)
  await reader.keyboard.press('Escape')

  const cell = reader.getByRole('gridcell').first()
  const shown = await cell.innerText()
  await cell.click()
  // Digits only: where nothing is typed in, letters are the app's shortcuts.
  await reader.keyboard.type('42')
  await reader.keyboard.press('Enter')
  await cell.click()
  await reader.keyboard.press('Delete')
  await expect(cell).toHaveText(shown)

  // They can still sort and rearrange it for themselves; nothing is saved.
  const columnMenu = async (entry: string) => {
    await reader
      .getByRole('columnheader', { name: /Titre/ })
      .click({ button: 'right' })
    await reader.getByRole('menu').getByRole('button', { name: entry }).click()
  }

  const titres = async () =>
    (await reader.getByRole('gridcell').allInnerTexts()).join('|')

  const unsorted = await titres()
  await columnMenu('↓ Desc')
  await expect.poll(titres).not.toBe(unsorted)
  const sorted = await titres()
  await columnMenu('Move left')
  await expect(reader.getByRole('columnheader').first()).toContainText('Titre')
  await expect.poll(titres).not.toBe(sorted)
  await reader.reload()
  await expect(reader.getByText('Read-only', { exact: true })).toBeVisible()
  await expect.poll(titres).toBe(unsorted)
  expect(writes).toEqual([])
  expect(await storedSheet()).toEqual(untouched)
  await context.close()

  await open(page, `/sheets/${sheetId}`)
  await expect(page.getByText(/^New run/)).toBeVisible()
  await expect(page.getByText('Read-only', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'More sheet tools' }).click()
  await expect(
    page.getByRole('menuitem', { name: 'New column…' }),
  ).toBeVisible()
})
