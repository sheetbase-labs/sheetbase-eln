import { createHash } from 'node:crypto'

import { expect, test } from 'playwright/test'

import { ZipWriter } from '../../../src/lib/export/zip'
import {
  createProject,
  open,
  signIn,
  uniqueName,
  waitForHydration,
  withAdminDb,
} from './helpers'

test.setTimeout(150_000)
test.use({ viewport: { width: 1400, height: 900 } })

test.beforeEach(async ({ page }) => {
  await signIn(page)
})

const sha = (bytes: Uint8Array) =>
  createHash('sha256').update(bytes).digest('hex')

// A small eLabFTW-style crate: two experiments, one with a picture, one with
// a file whose checksum does not match.
const PICTURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3, 4])

const TAMPERED = new TextEncoder().encode('tampered notes')

async function foreignArchive(first: string, second: string) {
  const writer = new ZipWriter()

  writer.add(
    'crate/ro-crate-metadata.json',
    JSON.stringify({
      '@context': 'https://w3id.org/ro/crate/1.1/context',
      '@graph': [
        { '@id': 'ro-crate-metadata.json', '@type': 'CreativeWork' },
        {
          '@id': './',
          '@type': 'Dataset',
          hasPart: [{ '@id': './one/' }, { '@id': './two/' }],
        },
        {
          '@id': './one/',
          '@type': 'Dataset',
          name: first,
          text: 'Ran the gel at 100 V.\nBand at 1.2 kb.',
          keywords: 'gel, cloning',
          identifier: 'ELAB-17',
          hasPart: [{ '@id': './one/gel.png' }],
        },
        {
          '@id': './one/gel.png',
          '@type': 'File',
          name: 'gel.png',
          encodingFormat: 'image/png',
          sha256: sha(PICTURE),
        },
        {
          '@id': './two/',
          '@type': 'Dataset',
          name: second,
          text: 'Second entry, no tags.',
          hasPart: [{ '@id': './two/notes.txt' }],
        },
        {
          '@id': './two/notes.txt',
          '@type': 'File',
          name: 'notes.txt',
          encodingFormat: 'text/plain',
          sha256: 'a'.repeat(64),
        },
      ],
    }),
  )
  writer.add('crate/one/gel.png', PICTURE)
  writer.add('crate/two/notes.txt', TAMPERED)

  return Buffer.from(await writer.stream())
}

test('notebooks from another ELN arrive as drafts with their files, and the database says so at each step', async ({
  page,
}) => {
  const first = uniqueName('Gel run')
  const second = uniqueName('Follow-up')
  const project = await createProject(page, uniqueName('Move-in project'))
  const projectId = project.split('/').pop() ?? ''

  await open(page, `/projects/${projectId}`)
  await waitForHydration(page)

  // 1. Nothing is in the project, and the import is offered.
  await expect(page.getByText('Nothing here yet')).toBeVisible()

  await page.getByRole('button', { name: 'Import from another ELN' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Choose a .eln file').first()).toBeVisible()

  // 2. Something that is not an archive is refused before anything is sent.
  await dialog.getByLabel('.eln archive').setInputFiles({
    name: 'notes.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not an archive'),
  })
  await expect(dialog.getByText('That is not a .eln file.')).toBeVisible()
  await expect(
    withAdminDb(async (db) =>
      db.query('select 1 from api.records where project_id = $1', [projectId]),
    ).then((result) => result.rowCount),
  ).resolves.toBe(0)

  // 3. A real archive imports. The result says what came in and what did not.
  await dialog.getByLabel('.eln archive').setInputFiles({
    name: 'elabftw-export.eln',
    mimeType: 'application/octet-stream',
    buffer: await foreignArchive(first, second),
  })

  const result = dialog.getByTestId('eln-import-result')
  await expect(result).toContainText('2 experiments imported as drafts')
  await expect(result).toContainText('1 file')
  await expect(result).toContainText('1 thing was left out')
  await expect(result).toContainText('"notes.txt" did not match its checksum')

  // 4. The database holds what the screen said.
  const imported = await withAdminDb(async (db) => {
    const experiments = await db.query<{
      id: string
      identifier: string
      title: string
      status: string
      tags: string[]
    }>(
      `select id, identifier, title, status, tags
         from api.records
        where project_id = $1 and kind = 'experiment'
        order by title`,
      [projectId],
    )

    const blocks = await db.query<{
      record_id: string
      type: string
      payload: Record<string, unknown>
    }>(
      `select record_id, type, payload from api.blocks
        where record_id = any($1) order by record_id, "order"`,
      [experiments.rows.map((r) => r.id)],
    )

    const files = await db.query<{
      record_id: string
      display_name: string
      media_type: string
      byte_size: string
      checksum: string
      status: string
    }>(
      `select f.record_id, f.display_name, f.media_type, f.byte_size, f.checksum, f.status
         from api.file_objects f join api.records r on r.id = f.record_id
        where r.project_id = $1`,
      [projectId],
    )

    const events = await db.query<{ payload: Record<string, unknown> }>(
      `select payload from api.change_events
        where entity_type = 'eln_import' and project_id = $1`,
      [projectId],
    )

    return {
      experiments: experiments.rows,
      blocks: blocks.rows,
      files: files.rows,
      events: events.rows,
    }
  })

  expect(imported.experiments.map((e) => [e.title, e.status])).toEqual(
    [first, second].sort().map((title) => [title, 'draft']),
  )

  const one = imported.experiments.find((e) => e.title === first)
  expect(one?.tags).toEqual(['gel', 'cloning'])

  const oneBlocks = imported.blocks.filter((b) => b.record_id === one?.id)
  expect(oneBlocks.map((b) => b.type)).toEqual([
    'rich_text',
    'file',
    'rich_text',
  ])
  expect(JSON.stringify(oneBlocks[0].payload)).toContain('Band at 1.2 kb.')
  expect(JSON.stringify(oneBlocks[2].payload)).toContain('ELAB-17')

  // Only the picture arrived; the tampered file was refused.
  expect(imported.files).toHaveLength(1)
  expect(imported.files[0]).toMatchObject({
    display_name: 'gel.png',
    media_type: 'image/png',
    byte_size: String(PICTURE.length),
    checksum: sha(PICTURE),
    status: 'active',
  })
  expect(oneBlocks[1].payload).toMatchObject({
    fileRecordId: imported.files[0].record_id,
    displayName: 'gel.png',
  })

  const twoBlocks = imported.blocks.filter(
    (b) =>
      b.record_id === imported.experiments.find((e) => e.title === second)?.id,
  )
  expect(twoBlocks.map((b) => b.type)).toEqual(['rich_text', 'rich_text'])

  expect(imported.events).toHaveLength(1)
  expect(imported.events[0].payload).toMatchObject({
    experiments: 2,
    files: 1,
    warnings: 1,
  })

  // 5. The stored bytes are the bytes that were in the archive.
  const downloaded = await page.evaluate(async (id) => {
    const response = await fetch(`/api/files/${id}/download`)
    const bytes = new Uint8Array(await response.arrayBuffer())

    return { ok: response.ok, bytes: Array.from(bytes) }
  }, imported.files[0].record_id)
  expect(downloaded.ok).toBe(true)
  expect(sha(new Uint8Array(downloaded.bytes))).toBe(sha(PICTURE))

  // 6. Closing the result refreshes the project, which now lists both drafts.
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('link', { name: first })).toBeVisible()
  await expect(page.getByRole('link', { name: second })).toBeVisible()
  await expect(page.getByText('Nothing here yet')).toHaveCount(0)

  // 7. The notebook shows the text and the attached file.
  await page.getByRole('link', { name: first }).click()
  await expect(page).toHaveURL(/\/experiments\/[0-9a-f-]{36}\/notebook/)
  await expect(page.getByText('Band at 1.2 kb.')).toBeVisible()
  await expect(page.getByText('gel.png').first()).toBeVisible()
})
