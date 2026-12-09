import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createExperiment,
  createProject,
  createUser,
  createWorkspace,
  open,
  signInAs,
  withAdminDb,
  uniqueName,
  waitForHydration,
} from './helpers'

/**
 * A sheet on a notebook page stays still. Its grid box is sized to its rows,
 * so nothing may toggle scrollbars, clip a row or move the page around it
 * while the page sits open, with the details side on or off.
 */
test.setTimeout(240_000)

test.use({ viewport: { width: 1440, height: 900 } })

const RESULTS = [
  ['Medium', 'Fold expansion', 'Purity'],
  ['Medium A', '41', '95.2'],
  ['Medium B', '39', '96.6'],
  ['Current medium', '—', '—'],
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

/** Watches the sheet for a few seconds and reports everything that changed. */
async function watchSheet(page: Page, millis: number) {
  return page.evaluate(async (duration) => {
    const grid = document.querySelector('[role=grid]')

    if (!(grid instanceof HTMLElement)) throw new Error('no grid')
    let removed = 0
    const states = new Set<string>()

    const observer = new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.removedNodes)
          if (node === grid || node.contains(grid)) removed += 1
    })

    observer.observe(document.body, { childList: true, subtree: true })
    const started = performance.now()

    while (performance.now() - started < duration) {
      let scroller: HTMLElement | null = grid
      const parts: string[] = []

      while (scroller && scroller.tagName !== 'MAIN') {
        const style = getComputedStyle(scroller)
        const clipsY = scroller.scrollHeight > scroller.clientHeight + 1
        const clipsX = scroller.scrollWidth > scroller.clientWidth + 1

        if (style.overflowY !== 'visible' && clipsY) parts.push('y-clipped')

        if (style.overflowX !== 'visible' && clipsX) parts.push('x-clipped')
        scroller = scroller.parentElement
      }

      const box = grid.getBoundingClientRect()

      states.add(
        `${[...new Set(parts)].join('+') || 'whole'} ${Math.round(box.width)}x${Math.round(box.height)}`,
      )
      await new Promise((resolve) => setTimeout(resolve, 50))
    }

    observer.disconnect()

    return { removed, states: [...states], stillThere: document.contains(grid) }
  }, millis)
}

test('NB-STEADY-01 a sheet with the details side open, read-only or editable, never changes under the reader', async ({
  page,
}) => {
  const founder = await createUser('Steady Sam')
  await createWorkspace(founder, 'Steady Labs', { setUp: true })
  await signInAs(page, founder)

  const projectPath = await createProject(page, uniqueName('Steady project'))

  await createExperiment(page, projectPath, uniqueName('Steady sheet'))
  await waitForHydration(page)
  await page.evaluate(() =>
    localStorage.setItem('sheetbase.sheet.details', 'on'),
  )
  await page.locator('.ProseMirror').first().click()
  await page.keyboard.type('/sheet')
  await page.keyboard.press('Enter')
  await page
    .getByText(/New run/)
    .first()
    .click()
  await pasteFromSpreadsheet(page, RESULTS)
  await expect(page.getByText(/Pasted 3 rows/)).toBeVisible()
  await page.reload()
  await page.getByRole('grid').first().waitFor()
  await page.waitForTimeout(2_000)

  for (const details of [false, true]) {
    await page.evaluate((on) => {
      if (on) localStorage.setItem('sheetbase.sheet.details', 'on')
      else localStorage.removeItem('sheetbase.sheet.details')
    }, details)
    await page.reload()
    await page.getByRole('grid').first().waitFor()
    await page.waitForTimeout(1_500)

    const name = details ? 'details side open' : 'plain sheet'

    await page.waitForTimeout(1_000)
    const seen = await watchSheet(page, 5_000)

    expect(seen.stillThere, name).toBe(true)
    expect(seen.removed, `${name}: the grid was torn down`).toBe(0)
    expect(seen.states, `${name}: the grid changed shape`).toHaveLength(1)
    expect(seen.states[0], `${name}: a row is cut off`).not.toMatch(/y-clipped/)

    // The plain sheet fits its page; only the details side may need a
    // sideways scroll on a narrow page.
    if (!details)
      expect(seen.states[0], `${name}: sideways scroll`).toMatch(/^whole /)
  }
})

test('NB-STEADY-02 a reader of a sheet can select its cells and copy them', async ({
  page,
  browser,
}) => {
  const founder = await createUser('Select Sue')
  const reader = await createUser('Reader Rae')

  const workspaceId = await createWorkspace(founder, 'Select Labs', {
    setUp: true,
  })

  await withAdminDb((db) =>
    db.query(
      `insert into api.workspace_memberships(workspace_id, user_id, role)
       values ($1, $2, 'member')`,
      [workspaceId, reader.id],
    ),
  )
  await signInAs(page, founder)
  const projectPath = await createProject(page, uniqueName('Select project'))

  const experimentId = await createExperiment(
    page,
    projectPath,
    uniqueName('Select sheet'),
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

  await withAdminDb(async (db) => {
    await db.query(
      `insert into api.project_access(workspace_id, project_id, user_id, access_level, can_view, can_edit, can_review, can_manage, granted_by_user_id)
       values ($1, $2, $3, 'viewer', true, false, false, false, $4)`,
      [workspaceId, projectPath.split('/').pop(), reader.id, founder.id],
    )
    await db.query(
      `update api.records set status = 'in_progress' where id = $1`,
      [experimentId],
    )
  })

  const context = await browser.newContext({
    baseURL: 'http://127.0.0.1:3100',
    viewport: { width: 1440, height: 900 },
    permissions: ['clipboard-read', 'clipboard-write'],
  })

  const page2 = await context.newPage()

  await signInAs(page2, reader)
  await open(page2, `/experiments/${experimentId}/notebook`)
  await expect(page2.getByRole('grid').first()).toBeVisible({ timeout: 30_000 })
  await page2
    .getByRole('gridcell', { name: /Medium A/ })
    .first()
    .click()
  await page2.keyboard.press('ControlOrMeta+c')
  await expect
    .poll(() => page2.evaluate(() => navigator.clipboard.readText()))
    .toContain('Medium A')

  // A double click selects the cell's own text.
  await page2
    .getByRole('gridcell', { name: /Medium B/ })
    .first()
    .dblclick()
  await expect
    .poll(() => page2.evaluate(() => window.getSelection()?.toString() ?? ''))
    .toContain('Medium B')
  await context.close()
})
