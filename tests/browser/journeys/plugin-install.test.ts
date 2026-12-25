import { execFileSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'playwright/test'
import { z } from 'zod'

import {
  createExperiment,
  createProject,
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

// Run the helper's command line the way an author would.
function helper(...args: string[]): string {
  return execFileSync(
    'python3',
    [
      '-I',
      '-c',
      'import sys; sys.path.insert(0, sys.argv[1]); from sheetbase_plugin.cli import main; sys.exit(main(sys.argv[2:]))',
      path.join(examples, 'src'),
      ...args,
    ],
    { stdio: 'pipe', encoding: 'utf8' },
  )
}

function pack(example: string, into: string): string {
  const out = path.join(into, `${example}.sbplugin`)

  helper('pack', path.join(examples, 'examples', example), '-o', out)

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
      await expect(
        row.getByText('Added, not on').filter({ visible: true }),
      ).toBeVisible()
      await row.getByRole('switch').click()
      await expect(row.getByRole('switch')).toBeChecked()
      await expect(row.getByText('Added, not on')).toHaveCount(0)

      // It stays on after a reload: the switch was saved, not just shown.
      await page.reload()
      await expect(
        page.getByRole('row', { name }).getByRole('switch'),
      ).toBeChecked()
    }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('PLUG-02 a plugin started with init runs its Python in the app and shows the answer', async ({
  page,
}) => {
  const work = mkdtempSync(path.join(tmpdir(), 'plugin-starter-'))

  try {
    // The starter is what an author gets from `init --kind calculator`: it
    // tests clean on their machine, packs, and uploads without any change.
    const folder = path.join(work, 'stock-dilution')

    helper('init', folder, '--kind', 'calculator')
    expect(helper('test', folder)).toContain('1 passed, 0 failed')

    const file = path.join(work, 'stock-dilution.sbplugin')

    helper('pack', folder, '-o', file)

    const owner = await createUser(uniqueName('Starter owner'))
    await createWorkspace(owner, uniqueName('Starter lab'), { setUp: true })
    await signInAs(page, owner)
    await open(page, '/settings/workspace/plugins')

    await page.getByRole('button', { name: 'Add a plugin' }).click()
    await page.getByLabel('Choose a plugin file').setInputFiles(file)

    const dialog = page.getByRole('dialog')

    await expect(dialog.getByText('What it adds')).toBeVisible()
    await dialog.getByRole('checkbox').click()
    await dialog.getByRole('button', { name: 'Add plugin' }).click()

    const row = page.getByRole('row', { name: 'Stock Dilution' })

    await row.getByRole('switch').click()
    await expect(row.getByRole('switch')).toBeChecked()

    // The calculator sits in the bench calculator of a notebook.
    const project = await createProject(page, uniqueName('Starter project'))

    await createExperiment(page, project, uniqueName('Starter experiment'))
    await page
      .getByRole('button', { name: /^Insert block after/ })
      .first()
      .click()
    await page
      .getByRole('combobox', { name: /Insert block/ })
      .fill('Calculator')
    await page.keyboard.press('Enter')

    const calculator = page.getByRole('dialog', { name: 'Bench calculator' })

    await calculator.getByRole('tab', { name: 'More' }).click()
    await calculator
      .getByRole('textbox', { name: 'Stock concentration' })
      .fill('10')
    await calculator
      .getByRole('textbox', { name: 'Target concentration' })
      .fill('1')
    await calculator.getByRole('textbox', { name: 'Final volume' }).fill('50')
    await calculator.getByRole('button', { name: 'Calculate' }).click()

    // 1 / 10 of 50 µL is 5 µL: the plugin's own Python worked it out.
    await expect(calculator.getByText('Stock to add')).toBeVisible()
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('PLUG-03 a screen started with init calls an app tool and shows what came back', async ({
  page,
}) => {
  const work = mkdtempSync(path.join(tmpdir(), 'plugin-page-'))

  try {
    const folder = path.join(work, 'search-page')

    helper('init', folder, '--kind', 'page')

    const file = path.join(work, 'search-page.sbplugin')

    helper('pack', folder, '-o', file)

    const owner = await createUser(uniqueName('Page owner'))
    await createWorkspace(owner, uniqueName('Page lab'), { setUp: true })
    await signInAs(page, owner)
    await open(page, '/settings/workspace/plugins')

    await page.getByRole('button', { name: 'Add a plugin' }).click()
    await page.getByLabel('Choose a plugin file').setInputFiles(file)

    const dialog = page.getByRole('dialog')

    await expect(dialog.getByText('What it adds')).toBeVisible()
    await dialog.getByRole('checkbox').click()
    await dialog.getByRole('button', { name: 'Add plugin' }).click()

    const row = page.getByRole('row', { name: 'Search Page' })

    await row.getByRole('switch').click()
    await expect(row.getByRole('switch')).toBeChecked()

    // One experiment the page can find.
    const title = uniqueName('Searchable')
    const project = await createProject(page, uniqueName('Page project'))

    await createExperiment(page, project, title)
    await open(page, '/plugins/search-page/home')

    // The page's own box calls sheetbase.search; the starter asked for the
    // projects:read scope it needs, so the answer comes back as a count.
    const frame = page.frameLocator('iframe')

    await frame.getByLabel('Words to find').fill(title)
    await frame.getByLabel('Words to find').press('Tab')
    await expect(frame.getByText('1 found.')).toBeVisible()
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})

test('PLUG-SIGN-01 an administrator adds a plugin from the catalogue after seeing who signed it, and a signed plugin whose key is not trusted is refused', async ({
  page,
}) => {
  const work = mkdtempSync(path.join(tmpdir(), 'plugin-catalogue-'))

  try {
    const owner = await createUser(uniqueName('Catalogue owner'))
    await createWorkspace(owner, uniqueName('Catalogue lab'), { setUp: true })
    await signInAs(page, owner)
    await open(page, '/settings/workspace/plugins')

    await page.getByRole('button', { name: 'Add a plugin' }).click()

    const dialog = page.getByRole('dialog')
    const entry = dialog.getByRole('listitem').filter({ hasText: 'Cell count' })

    // The list says what it adds, how much access it asks for and who signed
    // it, before anything is installed.
    await expect(entry.getByText('Not signed')).toBeVisible()
    await expect(entry.getByText(/^Adds \d+$/)).toBeVisible()
    await entry.getByRole('button', { name: 'Review' }).click()

    await expect(dialog.getByText('What it adds')).toBeVisible()
    await expect(dialog.getByText('Not signed').first()).toBeVisible()
    await dialog.getByRole('checkbox').click()
    await dialog.getByRole('button', { name: 'Add plugin' }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Not now' })
      .click()

    const row = page.getByRole('row', { name: 'Cell count' })

    await expect(
      row.getByText('Added, not on').filter({ visible: true }),
    ).toBeVisible()

    // A plugin signed with a key this install has never heard of is refused
    // with a plain message, and nothing is added.
    const folder = path.join(work, 'dilution-block')

    cpSync(path.join(examples, 'examples', 'dilution-block'), folder, {
      recursive: true,
    })

    const tool = fileURLToPath(
      new URL('../../../scripts/plugin-signing.mjs', import.meta.url),
    )

    const generated = execFileSync(
      'node',
      [tool, 'keygen', path.join(work, 'stranger')],
      { encoding: 'utf8' },
    )

    const publicKey = z
      .object({ publicKey: z.string() })
      .parse(
        JSON.parse(generated.slice(0, generated.indexOf('\n}') + 2)),
      ).publicKey

    const out = path.join(work, 'signed.sbplugin')

    helper('pack', folder, '-o', out)
    execFileSync('node', [
      tool,
      'sign',
      out,
      path.join(work, 'stranger.private.pem'),
    ])

    await page.getByRole('button', { name: 'Add a plugin' }).click()
    await page.getByLabel('Choose a plugin file').setInputFiles(out)
    await expect(
      page.getByRole('dialog').getByText(/doesn’t trust/),
    ).toBeVisible()
    await expect(
      page.getByRole('dialog').getByText('What it adds'),
    ).toHaveCount(0)
    await page.keyboard.press('Escape')

    // The lab chooses to trust that signer. The same file now installs and
    // shows who signed it.
    await page.getByRole('button', { name: 'More plugin options' }).click()
    await page.getByRole('menuitem', { name: 'Signers' }).click()

    const signers = page.getByRole('dialog')

    await signers.getByLabel('Name').fill('Stranger Labs')
    await signers.getByLabel('Public key').fill(publicKey)
    await signers.getByRole('button', { name: 'Trust this signer' }).click()
    await expect(
      signers.getByRole('listitem').filter({ hasText: 'Stranger Labs' }),
    ).toBeVisible()
    await signers.getByRole('button', { name: 'Close' }).click()

    await page.getByRole('button', { name: 'Add a plugin' }).click()
    await page.getByLabel('Choose a plugin file').setInputFiles(out)
    await expect(
      page.getByRole('dialog').getByText('Signed by Stranger Labs').first(),
    ).toBeVisible()
    await page.getByRole('dialog').getByRole('checkbox').click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Add plugin' })
      .click()

    const signed = page.getByRole('row', { name: 'Dilution tools' })

    await expect(signed.getByText('Signed by Stranger Labs')).toBeVisible()

    // Removing the signer doesn't switch the plugin off or take it away: it
    // is marked.
    await page.getByRole('button', { name: 'More plugin options' }).click()
    await page.getByRole('menuitem', { name: 'Signers' }).click()
    await page
      .getByRole('dialog')
      .getByRole('listitem')
      .filter({ hasText: 'Stranger Labs' })
      .getByRole('button', { name: 'Remove' })
      .click()
    await page.getByRole('button', { name: 'Stop trusting' }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Close' })
      .click()

    await expect(
      signed.getByText('Signed by a key you no longer trust'),
    ).toBeVisible()
    await expect(
      signed.getByText('Added, not on').filter({ visible: true }),
    ).toBeVisible()
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
})
