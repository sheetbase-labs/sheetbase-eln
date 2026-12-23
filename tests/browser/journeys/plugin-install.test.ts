import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  open,
  signInAs,
  uniqueName,
} from './helpers'

test.setTimeout(120_000)

test.use({ viewport: { width: 1280, height: 900 } })

const examples = fileURLToPath(
  new URL('../../../sdks/plugin-python', import.meta.url),
)

// Pack an example with the helper the way an author would.
function pack(example: string, into: string): string {
  const out = path.join(into, `${example}.sbplugin`)

  execFileSync(
    'python3',
    [
      '-I',
      '-c',
      'import sys; sys.path.insert(0, sys.argv[1]); from sheetbase_plugin.cli import main; sys.exit(main(sys.argv[2:]))',
      path.join(examples, 'src'),
      'pack',
      path.join(examples, 'examples', example),
      '-o',
      out,
    ],
    { stdio: 'pipe' },
  )

  return out
}

test('PLUG-01 an administrator adds a plugin that brings a screen and one that brings logic, and switches both on', async ({
  page,
}) => {
  const work = mkdtempSync(path.join(tmpdir(), 'plugin-journey-'))

  try {
    const owner = await createUser(uniqueName('Plugin owner'))
    await createWorkspace(owner, uniqueName('Plugin lab'), { setUp: true })
    await signInAs(page, owner)
    await open(page, '/settings/workspace/plugins')

    // dilution-block adds a notebook block and a record panel (screen
    // points); cell-count adds operations (logic points). Both go through the
    // same page, and the page used to refuse every screen point.
    for (const [example, name, adds] of [
      ['dilution-block', 'Dilution tools', 'Dilution calculator'],
      ['cell-count', 'Cell count', 'Cell viability'],
    ] as const) {
      await page.getByRole('button', { name: 'Add a plugin' }).click()
      await page
        .getByLabel('Choose a plugin file')
        .setInputFiles(pack(example, work))

      const dialog = page.getByRole('dialog')

      await expect(dialog.getByText('What it adds')).toBeVisible()
      await expect(dialog.getByText(adds).first()).toBeVisible()
      await expect(
        dialog.getByText('That file could not be read.'),
      ).toHaveCount(0)
      await dialog.getByRole('checkbox').click()
      await dialog.getByRole('button', { name: 'Add plugin' }).click()

      // A plugin that brings its own setup opens the setup review next;
      // this journey is about the switch, so put that off.
      if (example === 'cell-count') {
        await page
          .getByRole('dialog')
          .getByRole('button', { name: 'Not now' })
          .click()
      }

      const row = page.getByRole('row', { name })

      await expect(row).toBeVisible()
      await expect(row.getByText('Added, not on')).toBeVisible()
      await row.getByRole('button', { name: 'Switch on' }).click()
      await expect(row.getByText('On', { exact: true })).toBeVisible()

      // It stays on after a reload: the switch was saved, not just shown.
      await page.reload()
      await expect(
        page.getByRole('row', { name }).getByText('On', { exact: true }),
      ).toBeVisible()
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})
