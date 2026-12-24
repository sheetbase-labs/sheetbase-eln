import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'playwright/test'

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

test.setTimeout(240_000)

test.use({ viewport: { width: 1280, height: 900 } })

const sdk = fileURLToPath(
  new URL('../../../sdks/plugin-python', import.meta.url),
)

function pack(into: string): string {
  const out = path.join(into, 'lab-places.sbplugin')

  execFileSync(
    'python3',
    [
      '-I',
      '-c',
      'import sys; sys.path.insert(0, sys.argv[1]); from sheetbase_plugin.cli import main; sys.exit(main(sys.argv[2:]))',
      path.join(sdk, 'src'),
      'pack',
      path.join(sdk, 'examples', 'lab-places'),
      '-o',
      out,
    ],
    { stdio: 'pipe' },
  )

  return out
}

async function pluginStatus(workspaceId: string): Promise<string | undefined> {
  const stored = await withAdminDb((db) =>
    db.query<{ status: string }>(
      `select status from api.extensions where workspace_id = $1 and key = 'lab-places'`,
      [workspaceId],
    ),
  )

  return stored.rows[0]?.status
}

test('PLUG-02 a plugin adds a record button, a block action, slash commands and an assistant note', async ({
  page,
}) => {
  const work = mkdtempSync(path.join(tmpdir(), 'plugin-places-'))

  try {
    const owner = await createUser(uniqueName('Places owner'))
    const workspaceId = await createWorkspace(owner, uniqueName('Places lab'), {
      setUp: true,
    })
    await signInAs(page, owner)

    // 1. The install review shows what each place adds, including the note.
    await open(page, '/settings/workspace/plugins')
    await waitForHydration(page)
    await page.getByRole('button', { name: 'Add a plugin' }).click()
    await page.getByLabel('Choose a plugin file').setInputFiles(pack(work))

    const dialog = page.getByRole('dialog')

    await expect(dialog.getByText('Summarise this record')).toBeVisible()
    await expect(dialog.getByText('Count words')).toBeVisible()
    await expect(
      dialog.getByText('Today’s date').or(dialog.getByText("Today's date")),
    ).toBeVisible()
    await expect(dialog.getByText('How we name things')).toBeVisible()
    await expect(
      dialog.getByText(/Experiments are named PROJECT-date-initials/),
    ).toBeVisible()
    await dialog.getByRole('checkbox').click()
    await dialog.getByRole('button', { name: 'Add plugin' }).click()

    const onOff = page.getByRole('switch', {
      name: 'Switch Lab places on or off',
    })

    await onOff.click()
    await expect(onOff).toBeChecked()
    await expect.poll(() => pluginStatus(workspaceId)).toBe('enabled')

    // 2. The record button shows on an experiment and sends that record.
    const projectPath = await createProject(page, uniqueName('Places project'))
    const experimentId = await createExperiment(
      page,
      projectPath,
      uniqueName('Places run'),
    )

    const sent: Array<Record<string, unknown>> = []

    await page.route('**/api/plugins/run', async (route) => {
      const body = route.request().postDataJSON() as Record<string, unknown>

      sent.push(body)
      await route.fulfill({
        json: {
          kind: 'action',
          durationMs: 1,
          ...(body.point === 'slash-commands'
            ? { insert: 'Wednesday 23 December 2026' }
            : { notice: { tone: 'info', text: 'Summary ready.' } }),
        },
      })
    })

    await waitForHydration(page)
    await page.getByRole('button', { name: 'More experiment actions' }).click()
    await page.getByRole('menuitem', { name: 'Summarise this record' }).click()
    await expect(page.getByText('Summary ready.')).toBeVisible()
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      kind: 'place-action',
      point: 'record-actions',
      itemId: 'summarise',
    })
    expect(JSON.stringify(sent[0])).toContain(experimentId)

    // 2b. A text block's menu offers the block action and sends that block.
    await open(page, `/experiments/${experimentId}/notebook`)
    await waitForHydration(page)
    // The first click only wakes the block up; the second opens its menu.
    await expect(async () => {
      if ((await page.getByRole('menu').count()) === 0)
        await page
          .getByRole('button', { name: 'Block actions' })
          .first()
          .click()
      await expect(
        page.getByRole('menuitem', { name: 'Count words' }),
      ).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await page.getByRole('menuitem', { name: 'Count words' }).click()
    await expect.poll(() => sent.length).toBe(2)
    expect(sent[1]).toMatchObject({
      kind: 'place-action',
      point: 'block-actions',
      itemId: 'count-words',
    })

    // 3. A slash command puts its answer into the page where the / was.
    await open(page, `/experiments/${experimentId}/notebook`)
    await waitForHydration(page)
    const editor = page.locator('.ProseMirror').first()

    await editor.click()
    await page.keyboard.type('/date')
    await page.getByRole('option', { name: /Today.s date/ }).click()
    await expect(editor).toContainText('Wednesday 23 December 2026')
    expect(sent.at(-1)).toMatchObject({
      point: 'slash-commands',
      itemId: 'today',
    })

    // 4. Switching the plugin off on its own page takes every place away.
    await open(page, '/settings/workspace/plugins/lab-places')
    await waitForHydration(page)
    await expect(
      page.getByRole('heading', { name: 'Record buttons' }),
    ).toBeVisible()
    const pageSwitch = page.getByRole('switch', {
      name: 'Switch Lab places on or off',
    })

    await pageSwitch.click()
    await expect(pageSwitch).not.toBeChecked()
    await expect.poll(() => pluginStatus(workspaceId)).toBe('disabled')
    await open(page, `/experiments/${experimentId}`)
    await waitForHydration(page)
    await page.getByRole('button', { name: 'More experiment actions' }).click()
    await expect(
      page.getByRole('menuitem', { name: 'Summarise this record' }),
    ).toHaveCount(0)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})
