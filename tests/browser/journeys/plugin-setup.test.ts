import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  createUser,
  createWorkspace,
  open,
  signInAs,
  uniqueName,
  withAdminDb,
} from './helpers'

test.setTimeout(240_000)

test.use({ viewport: { width: 1440, height: 1000 } })

const EXAMPLE = 'sdks/plugin-python/examples/cell-count'

interface SetupDocument {
  contents: {
    termLists: { key: string; terms: { key: string; label: string }[] }[]
  }
}

// The example plugin, packed as a version of the author's choosing.
async function pack(
  version: string,
  change?: (setup: SetupDocument) => void,
): Promise<string> {
  const read = (name: string) => readFile(join(EXAMPLE, name), 'utf8')
  const manifest = JSON.parse(await read('plugin.json'))
  // SAFETY: the example's own setup.json, whose shape SetupDocument names.
  const setup = JSON.parse(await read('setup.json')) as SetupDocument

  manifest.version = version
  change?.(setup)

  const zip = zipSync({
    'plugin.json': strToU8(JSON.stringify(manifest)),
    'setup.json': strToU8(JSON.stringify(setup)),
    'python/counting.py': strToU8(await read('python/counting.py')),
  })

  // A plain path: the test output folder holds a curly apostrophe, which the
  // file picker does not take.
  const folder = join(tmpdir(), `plugin-setup-${Date.now()}`)

  await mkdir(folder, { recursive: true })
  const path = join(folder, `cell-count-${version}.sbplugin`)

  await writeFile(path, zip)

  return path
}

const cellCount = (page: Page) => page.getByRole('row', { name: /Cell count/ })

// The plugin's own page has its settings in the ⋯ menu by the switch.
async function rowMenuItem(page: Page, name: string) {
  const more = page.getByRole('button', { name: 'More for Cell count' })

  if ((await more.count()) === 0)
    await page.getByRole('link', { name: 'Cell count', exact: true }).click()
  await more.click()
  await page.getByRole('menuitem', { name }).click()
}

const one = (workspaceId: string, sql: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<Record<string, string>>(sql, [workspaceId])

    return rows
  })

const termsOf = async (workspaceId: string) =>
  (
    await one(
      workspaceId,
      `select t.key, t.label from api.term_list_terms t
         join api.term_lists l on l.id = t.term_list_id
        where l.workspace_id = $1 and l.key = 'culture_media' order by t.key`,
    )
  ).map((row) => `${row.key}=${row.label}`)

const recordTypes = async (workspaceId: string) =>
  (
    await one(
      workspaceId,
      `select key from api.record_models where workspace_id = $1 and key = 'cell_culture_flask'`,
    )
  ).length

// The picker is server-rendered and React takes it over while the page
// settles; a file chosen in that moment is lost, so choose again until the
// page has taken it.
async function choosePlugin(page: Page, path: string) {
  await page.getByRole('button', { name: 'Add a plugin' }).first().click()
  const input = page.getByLabel('Choose a plugin file')

  await expect(async () => {
    await input.setInputFiles(path)
    await expect(
      page.getByRole('button', { name: 'Choose a different file' }),
    ).toBeVisible({ timeout: 4_000 })
  }).toPass({ timeout: 60_000 })
}

test('a plugin brings its own setup: reviewed when added, taken item by item, upgraded without overwriting, and left in place when removed', async ({
  page,
}) => {
  const owner = await createUser(uniqueName('Plugin owner'))

  const workspace = await createWorkspace(owner, uniqueName('Plugin lab'), {
    setUp: true,
  })

  await signInAs(page, owner)
  await open(page, '/settings/workspace/plugins')
  await expect(
    page.getByRole('heading', { name: 'Plugins', exact: true }),
  ).toBeVisible()
  await expect(cellCount(page)).toHaveCount(0)

  // 1. Choosing the file shows what its setup would do. Nothing is added yet.
  await choosePlugin(page, await pack('1.0.0'))
  const review = page.getByRole('dialog')

  await expect(review.getByText('It brings its own setup')).toBeVisible()
  await expect(review.getByText(/Term list: Culture medium/)).toBeVisible()
  await expect(
    review.getByText(/Record type: Cell culture flask/),
  ).toBeVisible()
  await expect(review.getByText('2 new')).toBeVisible()
  expect(await termsOf(workspace)).toEqual([])
  expect(await recordTypes(workspace)).toBe(0)

  // 2. Adding the plugin still adds none of it; the choice comes next.
  await review.getByText(/I have read what this plugin does/).click()
  await review.getByRole('button', { name: 'Add plugin' }).click()
  const setup = page.getByRole('dialog', { name: /Cell count: setup/ })

  await expect(setup).toBeVisible({ timeout: 60_000 })
  await expect(setup.getByText('Culture medium')).toBeVisible()
  await expect(setup.getByText('Cell culture flask')).toBeVisible()
  expect(await termsOf(workspace)).toEqual([])

  // 3. Not now: the plugin row says its setup is waiting.
  await setup.getByRole('button', { name: 'Not now' }).click()
  await expect(
    cellCount(page).getByText('Setup to review').filter({ visible: true }),
  ).toBeVisible()
  expect(await termsOf(workspace)).toEqual([])

  // 4. Taking it adds the term list and the record type, and clears the flag.
  await cellCount(page).getByRole('button', { name: 'Review' }).click()
  await page
    .getByRole('dialog', { name: /Cell count: setup/ })
    .getByRole('button', { name: 'Add to my lab' })
    .click()
  await expect(page.getByText('What was imported')).toBeVisible({
    timeout: 60_000,
  })
  expect(await termsOf(workspace)).toEqual([
    'dmem=DMEM',
    'emem=EMEM',
    'rpmi_1640=RPMI 1640',
  ])
  expect(await recordTypes(workspace)).toBe(1)
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('Setup to review')).toHaveCount(0)

  // 5. The lab edits what the plugin made. An update then shows the setup as
  //    changed and keeps the lab's own edit unless it is told otherwise.
  await withAdminDb((db) =>
    db.query(
      `update api.term_list_terms t set label = 'Our DMEM'
         from api.term_lists l
        where l.id = t.term_list_id and l.workspace_id = $1 and t.key = 'dmem'`,
      [workspace],
    ),
  )
  await open(page, '/settings/workspace/plugins')
  await choosePlugin(
    page,
    await pack('1.1.0', (setupDocument) => {
      setupDocument.contents.termLists[0].terms.push({
        key: 'dmem_f12',
        label: 'DMEM/F-12',
      })
    }),
  )
  const update = page.getByRole('dialog')

  await expect(update.getByText('1 differ from yours')).toBeVisible()
  await update.getByText(/I have read what this plugin does/).click()
  await update.getByRole('button', { name: 'Update plugin' }).click()
  const changed = page.getByRole('dialog', { name: /Cell count: setup/ })

  await expect(changed.getByText('Differs from your lab')).toBeVisible({
    timeout: 60_000,
  })
  // The default is to leave the lab's version alone, so there is nothing to
  // press until the admin chooses something.
  await expect(
    changed.getByRole('button', { name: 'Add to my lab' }),
  ).toBeDisabled()
  await changed.getByRole('button', { name: 'Not now' }).click()
  await expect(
    cellCount(page).getByText('Setup changed').filter({ visible: true }),
  ).toBeVisible()
  expect(await termsOf(workspace)).toEqual([
    'dmem=Our DMEM',
    'emem=EMEM',
    'rpmi_1640=RPMI 1640',
  ])

  // 6. Choosing "Add what's missing" brings the new term and still keeps the
  //    lab's name for DMEM.
  await cellCount(page).getByRole('button', { name: 'Review' }).click()
  const again = page.getByRole('dialog', { name: /Cell count: setup/ })

  await again
    .getByRole('combobox', { name: /Culture medium: Your choice/ })
    .selectOption({ label: 'Add what’s missing' })
  await again.getByRole('button', { name: 'Add to my lab' }).click()
  await expect(again.getByText('What was imported')).toBeVisible({
    timeout: 60_000,
  })
  expect(await termsOf(workspace)).toEqual([
    'dmem=Our DMEM',
    'dmem_f12=DMEM/F-12',
    'emem=EMEM',
    'rpmi_1640=RPMI 1640',
  ])
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByText('Setup changed')).toHaveCount(0)

  // The plugin's menu still opens the same review at any time.
  await rowMenuItem(page, 'Review setup')
  const last = page.getByRole('dialog', { name: /Cell count: setup/ })

  // Everything the plugin could add is in. What is left is the lab's own
  // rename, which it keeps, and the record type waiting to be published.
  await expect(last.getByText('Waiting to be published').first()).toBeVisible()
  await expect(last.getByText(/Keeps yours/)).toBeVisible()
  await expect(
    last.getByRole('button', { name: 'Add to my lab' }),
  ).toBeDisabled()
  await last.getByRole('button', { name: 'Not now' }).click()
  await expect(last).toHaveCount(0)

  // 7. Removing the plugin says what stays, and leaves all of it.
  await rowMenuItem(page, 'Remove')
  await expect(
    page.getByText(/stays in your lab with all its data/),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Remove plugin' }).click()
  await expect(page).toHaveURL(/\/settings\/workspace\/plugins$/)
  await expect(cellCount(page)).toHaveCount(0, { timeout: 30_000 })

  expect(await termsOf(workspace)).toHaveLength(4)
  expect(await recordTypes(workspace)).toBe(1)
})
