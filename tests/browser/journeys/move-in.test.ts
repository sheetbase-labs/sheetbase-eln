import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'playwright/test'
import type { Page } from 'playwright/test'

import {
  PROJECTS_CSV,
  USERS_CSV,
  samplesCsv,
} from '../../fixtures/move-in/messy-lab'
import { ZipWriter } from '../../../src/lib/export/zip'
import {
  createProject,
  createUser,
  createWorkspace,
  open,
  signInAs,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(420_000)

test.use({ viewport: { width: 1440, height: 1000 } })

const SAMPLES = samplesCsv(1_100)

// Items a move brings in: 2 people, 2 projects, every good sample, and the
// three nameless samples once the person names them by their old ID. The two
// orphans come in with their parent kept as text. One of the two tubes in the
// same place is left out.
const READY = 2 + 2 + (SAMPLES.rows - 1)

interface Counts {
  status: string
  items: number
  done: number
  failed: number
}

const moveCounts = (workspaceId: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{
      status: string
      item_count: number
      done_count: number
      failed_count: number
    }>(
      `select status, item_count, done_count, failed_count from api.lab_moves
        where workspace_id = $1 order by created_at desc limit 1`,
      [workspaceId],
    )

    const row = rows.at(0)

    if (!row) throw new Error('no move yet')

    return {
      status: row.status,
      items: row.item_count,
      done: row.done_count,
      failed: row.failed_count,
    } satisfies Counts
  })

const one = (workspaceId: string, sql: string) =>
  withAdminDb(async (db) => {
    const { rows } = await db.query<{ n: string }>(sql, [workspaceId])

    return Number(rows.at(0)?.n)
  })

async function writeFiles(): Promise<string[]> {
  const dir = join(tmpdir(), `move-in-journey-${Date.now()}`)

  await mkdir(dir, { recursive: true })

  const files = [
    ['users.csv', USERS_CSV],
    ['projects.csv', PROJECTS_CSV],
    ['samples_export_2026.csv', SAMPLES.csv],
  ] as const

  await Promise.all(
    files.map(([name, text]) => writeFile(join(dir, name), text)),
  )

  return files.map(([name]) => join(dir, name))
}

// The picker is server-rendered and React takes it over while the page
// settles; a file chosen in that moment is lost, so choose again until the
// page has taken them.
async function chooseFiles(page: Page, paths: string[]) {
  await expect(async () => {
    await page.locator('input[type=file]').setInputFiles(paths)
    await expect(
      page.getByRole('cell', { name: 'samples_export_2026.csv', exact: true }),
    ).toBeVisible({ timeout: 4_000 })
  }).toPass({ timeout: 60_000 })
}

async function checkAll(page: Page, paths: string[], room: string) {
  await open(page, '/settings/lab/move-in')
  await waitForHydration(page)
  await page.getByLabel('Where from').fill('LabGuru')
  await chooseFiles(page, paths)
  await page.getByLabel('Room for new freezers').selectOption({ label: room })
  await page.getByRole('button', { name: 'Match columns' }).click()

  // Columns were guessed from the names and the values.
  await page.getByRole('tab', { name: 'samples_export_2026.csv' }).click()
  await expect(
    page.getByRole('heading', { name: /samples_export_2026\.csv/ }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'Match values' }).click()
  await expect(page.getByText('Match values once for every row')).toBeVisible()
  await page.getByRole('button', { name: 'Check everything' }).click()
}

test('a lab moves in from messy exports: check, fix in bulk, stop, resume, re-run and undo', async ({
  page,
}) => {
  const owner = await createUser(uniqueName('Move-in owner'))

  const workspace = await createWorkspace(owner, uniqueName('Move-in lab'), {
    setUp: true,
  })

  await withAdminDb(async (db) => {
    const site = crypto.randomUUID()
    const room = crypto.randomUUID()

    await db.query(
      `insert into api.storage_sites (id, workspace_id, name, code) values ($1, $2, 'Main site', 'MAIN')`,
      [site, workspace],
    )
    await db.query(
      `insert into api.storage_rooms (id, workspace_id, site_id, name, code) values ($1, $2, $3, 'Move-in room', 'MIR')`,
      [room, workspace, site],
    )
  })

  const paths = await writeFiles()

  await signInAs(page, owner)

  // 1-3: add files, match columns and values, then the full check.
  await checkAll(page, paths, 'Move-in room')

  await expect(
    page.getByText(/This was a full check of every row/),
  ).toBeVisible({
    timeout: 60_000,
  })

  // Nothing is saved by checking.
  expect(
    await one(
      workspace,
      `select count(*) n from api.lab_moves where workspace_id = $1`,
    ),
  ).toBe(0)

  const problems = page.getByRole('table', { name: 'Problems' })

  await expect(problems.getByText('Items have no name')).toBeVisible()
  await expect(
    problems.getByText('“Made from” points to an ID that is in no file'),
  ).toBeVisible()
  await expect(problems.getByText('A box position is used twice')).toBeVisible()

  // The move cannot start while anything needs the person.
  await expect(page.getByRole('button', { name: /^Move in / })).toBeDisabled()

  // One choice fixes every row with the problem.
  await page.getByRole('button', { name: 'Use the old ID as the name' }).click()
  await page
    .getByRole('button', { name: 'Keep the old ID as text, no link' })
    .click()
  await page.getByRole('button', { name: 'Leave these out' }).click()

  const moveIn = page.getByRole('button', {
    name: `Move in ${READY.toLocaleString('en-GB')} items`,
  })

  await expect(moveIn).toBeEnabled({ timeout: 30_000 })
  await moveIn.click()

  // 5: the move runs in the background; this page just shows where it is.
  await expect(page).toHaveURL(/\/settings\/lab\/move-in\/[0-9a-f-]{36}/, {
    timeout: 60_000,
  })

  const moveUrl = page.url()

  await expect(page.getByRole('heading', { name: 'Moving in' })).toBeVisible()
  await expect(page.getByTestId('move-progress')).toContainText('Samples')

  // Stop once some of it has been saved: the rest waits.
  await expect(async () => {
    expect((await moveCounts(workspace)).done).toBeGreaterThan(0)
  }).toPass({ timeout: 90_000 })

  await page.getByRole('button', { name: 'Stop' }).click()
  await expect(
    page.getByRole('heading', { name: 'Move stopped' }),
  ).toBeVisible()

  await expect(async () => {
    const stopped = await moveCounts(workspace)

    expect(stopped.status).toBe('stopped')
    expect(stopped.done).toBeLessThan(stopped.items)
  }).toPass({ timeout: 30_000 })

  const partway = await moveCounts(workspace)

  expect(partway.items).toBe(READY)

  // Leave the page and come back: it still says where the move is.
  await open(page, '/settings/lab/move-in')
  await expect(page.getByText('A move is in progress')).toBeVisible()
  // The bell lists the stopped move too, with a link back to its page.
  await page.getByRole('button', { name: /Notifications/ }).click()

  const bellMove = page.getByTestId('background-move')

  await expect(bellMove).toContainText('Stopped')
  await bellMove.getByRole('button', { name: 'Open' }).click()
  await expect(page).toHaveURL(moveUrl)

  await open(page, '/settings/lab/move-in')
  await page.getByRole('button', { name: 'See where it is' }).click()
  await expect(page).toHaveURL(moveUrl)
  await expect(
    page.getByRole('heading', { name: 'Move stopped' }),
  ).toBeVisible()

  // Resume carries on from where it stopped and finishes.
  await page.getByRole('button', { name: 'Resume' }).click()
  await expect(page.getByRole('heading', { name: 'Moved in' })).toBeVisible({
    timeout: 240_000,
  })

  const done = await moveCounts(workspace)

  expect(done).toEqual({
    status: 'done',
    items: READY,
    done: READY,
    failed: 0,
  })

  // The saved data, not just the screen.
  expect(
    await one(
      workspace,
      `select count(*) n from api.lab_move_items i join api.lab_moves m on m.id = i.move_id
        where m.workspace_id = $1 and i.kind = 'samples' and i.state = 'done'`,
    ),
  ).toBe(SAMPLES.rows - 1)

  // A nameless sample came in named by its old ID, and old IDs are findable.
  expect(
    await one(
      workspace,
      `select count(*) n from api.records r where r.workspace_id = $1 and r.title = 'LG-X1'`,
    ),
  ).toBe(1)
  expect(
    await one(
      workspace,
      `select count(*) n from api.record_aliases where workspace_id = $1 and alias = 'LG-00013'`,
    ),
  ).toBe(1)

  // Types spelled three ways became one term.
  expect(
    await one(
      workspace,
      `select count(distinct r.properties ->> 'sampleType') n from api.records r
        where r.workspace_id = $1 and r.title like 'HEK293 %lysate%'`,
    ),
  ).toBe(1)

  // Nothing is backdated: Sheetbase's own created date is today; the old
  // date is kept beside it.
  expect(
    await one(
      workspace,
      `select count(*) n from api.moved_in_origins where workspace_id = $1 and old_id = 'LG-00013'
          and first_made_on = date '2019-03-13'`,
    ),
  ).toBe(1)

  // The done page shows one item the move really brought in, linked.
  await open(page, moveUrl.replace(/^https?:\/\/[^/]+/, ''))
  await expect(page.getByText('How a moved-in item shows')).toBeVisible()
  await expect(page.getByText(/\(as recorded in LabGuru\)/)).toBeVisible()

  // Run again with the same files: everything is already in.
  await checkAll(page, paths, 'Move-in room')
  await expect(
    page.getByText(/This was a full check of every row/),
  ).toBeVisible({
    timeout: 60_000,
  })
  await expect(
    page.getByText('Matched by old ID, email or name, and skipped'),
  ).toBeVisible()

  // Everything the first move brought in is matched and skipped, so nothing is
  // made twice: at least every sample but the one left out.
  const skipped = await page
    .locator('dl', { hasText: 'Already in Sheetbase' })
    .innerText()

  const skippedCount = Number(
    /Already in Sheetbase\s+([\d,]+)/.exec(skipped)?.[1]?.replaceAll(',', ''),
  )

  expect(skippedCount).toBeGreaterThanOrEqual(SAMPLES.rows - 1)

  // Undo: items nobody has changed are archived, never deleted.
  await open(page, moveUrl.replace(/^https?:\/\/[^/]+/, ''))
  await page.getByRole('button', { name: 'Undo this move' }).click()
  await page.getByRole('button', { name: 'Undo the move' }).click()
  await expect(page.getByRole('heading', { name: 'Move undone' })).toBeVisible({
    timeout: 120_000,
  })
  await expect(page.getByText('Undo possible')).toHaveCount(0)

  await expect(async () => {
    expect((await moveCounts(workspace)).status).toBe('undone')
  }).toPass({ timeout: 120_000 })

  const archived = await one(
    workspace,
    `select count(*) n from api.records r join api.lab_move_items i on i.created_record_id = r.id
       join api.lab_moves m on m.id = i.move_id
      where m.workspace_id = $1 and r.archived_at is not null`,
  )

  expect(archived).toBe(SAMPLES.rows - 1)

  // The records are still there (never deleted), and their old IDs are free
  // again so a later move can bring them in fresh.
  expect(
    await one(
      workspace,
      `select count(*) n from api.records r join api.lab_move_items i on i.created_record_id = r.id
         join api.lab_moves m on m.id = i.move_id where m.workspace_id = $1`,
    ),
  ).toBe(SAMPLES.rows - 1)
  expect(
    await one(
      workspace,
      `select count(*) n from api.record_aliases where workspace_id = $1 and alias = 'LG-00013'`,
    ),
  ).toBe(0)
})

test('a downloaded template goes straight back in with nothing to fix', async ({
  page,
}) => {
  const owner = await createUser(uniqueName('Template owner'))

  const workspace = await createWorkspace(owner, uniqueName('Template lab'), {
    setUp: true,
  })

  await signInAs(page, owner)
  await open(page, '/settings/lab/move-in')
  await waitForHydration(page)

  const download = page.waitForEvent('download')

  await page.getByRole('button', { name: 'Download templates' }).click()
  await page.getByRole('menuitem', { name: 'People' }).click()

  const saved = join(tmpdir(), `move-in-template-${Date.now()}`)

  await mkdir(saved, { recursive: true })

  const file = join(saved, (await download).suggestedFilename())

  await (await download).saveAs(file)

  await expect(async () => {
    await page.locator('input[type=file]').setInputFiles([file])
    await expect(
      page.getByRole('cell', { name: 'people-template.csv', exact: true }),
    ).toBeVisible({ timeout: 4_000 })
  }).toPass({ timeout: 60_000 })

  await expect(
    page.getByRole('button', { name: 'Add more files' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Match columns' }).click()
  await page.getByRole('button', { name: 'Match values' }).click()
  await page.getByRole('button', { name: 'Check everything' }).click()
  await expect(
    page.getByText(/This was a full check of every row/),
  ).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText('Items have no name')).toHaveCount(0)
  await page.getByRole('button', { name: 'Move in 1 items' }).click()

  await expect(async () => {
    expect((await moveCounts(workspace)).done).toBe(1)
  }).toPass({ timeout: 120_000 })

  await expect(async () => {
    expect(await moveCounts(workspace)).toMatchObject({
      status: 'done',
      items: 1,
      done: 1,
      failed: 0,
    })
  }).toPass({ timeout: 60_000 })
})

async function notebook() {
  const writer = new ZipWriter()

  writer.add(
    'crate/ro-crate-metadata.json',
    JSON.stringify({
      '@context': 'https://w3id.org/ro/crate/1.1/context',
      '@graph': [
        { '@id': 'ro-crate-metadata.json', '@type': 'CreativeWork' },
        { '@id': './', '@type': 'Dataset', hasPart: [{ '@id': './one/' }] },
        {
          '@id': './one/',
          '@type': 'Dataset',
          name: 'Moved-in gel run',
          text: 'Ran the gel at 100 V.',
        },
      ],
    }),
  )

  return Buffer.from(await writer.stream())
}

test('a notebook and a data file move in with the lab; a data file over the limit is left out', async ({
  page,
}) => {
  const owner = await createUser(uniqueName('Files owner'))

  const workspace = await createWorkspace(owner, uniqueName('Files lab'), {
    setUp: true,
  })

  await signInAs(page, owner)
  await createProject(page, uniqueName('Files project'))

  const dir = join(tmpdir(), `move-in-files-${Date.now()}`)

  await mkdir(dir, { recursive: true })

  const eln = join(dir, 'bench.eln')
  const results = join(dir, 'results.csv')
  const big = join(dir, 'big.csv')

  await writeFile(eln, await notebook())
  await writeFile(results, 'Sample,Reading\nA,1\nB,2\nC,3\n')
  await writeFile(
    big,
    [
      'Sample,Reading',
      ...Array.from({ length: 3_001 }, (_, i) => `S${i},${i}`),
    ].join('\n'),
  )

  await open(page, '/settings/lab/move-in')
  await waitForHydration(page)
  await page.getByLabel('Where from').fill('LabGuru')

  await expect(async () => {
    await page.locator('input[type=file]').setInputFiles([eln, results, big])
    await expect(
      page.getByRole('cell', { name: 'bench.eln', exact: true }),
    ).toBeVisible({ timeout: 4_000 })
  }).toPass({ timeout: 60_000 })

  // The tables are kept whole, as data files.
  for (const name of ['results.csv', 'big.csv']) {
    await page
      .getByLabel(`What ${name} holds`)
      .selectOption({ label: 'Data file' })
    await expect(page.getByLabel(`What ${name} holds`)).toHaveValue('datafiles')
  }

  await page
    .getByLabel('Project for samples without one')
    .selectOption({ index: 1 })
  await page.getByRole('button', { name: 'Match columns' }).click()
  await page.getByRole('button', { name: 'Match values' }).click()
  await page.getByRole('button', { name: 'Check everything' }).click()

  // The big file can't come in; it is flagged before anything is saved.
  await expect(
    page.getByText('The data file has too many rows to move in'),
  ).toBeVisible({ timeout: 60_000 })
  await expect(
    page.getByRole('button', { name: 'Move in 2 items' }),
  ).toBeDisabled()
  await page.getByRole('button', { name: 'Leave these out' }).click()
  await page.getByRole('button', { name: 'Move in 2 items' }).click()

  await expect(page.getByRole('heading', { name: 'Moved in' })).toBeVisible({
    timeout: 180_000,
  })

  expect(await moveCounts(workspace)).toMatchObject({
    status: 'done',
    items: 2,
    done: 2,
    failed: 0,
  })

  // Brought in as drafts and a dataset, each with its own progress line.
  await expect(page.getByTestId('move-progress')).toContainText('Notebooks')
  await expect(page.getByTestId('move-progress')).toContainText('Data files')
  await expect(page.getByText('Left out by you')).toBeVisible()
})
