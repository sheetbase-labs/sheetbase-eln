import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const OWNER = 'files-owner'
const WS = '00000000-0000-4000-8000-0000000004c1'
const FILE_A = '00000000-0000-4000-8000-0000000004ca'
const FILE_B = '00000000-0000-4000-8000-0000000004cb'

let migrator: Client
let owner: Client
let project = ''

beforeAll(async () => {
  let asRole: (role: 'authenticator') => Promise<Client>

  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `INSERT INTO internal.user (id, name, email, "emailVerified") VALUES ($1, 'Files Owner', 'files-owner@sheetbase.test', true)`,
    [OWNER],
  )
  await migrator.query(
    `INSERT INTO api.workspaces (id, slug, name) VALUES ($1, 'move-files-ws', 'Move files') ON CONFLICT (id) DO NOTHING`,
    [WS],
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES ($1, $2, 'owner')`,
    [WS, OWNER],
  )
  owner = await asRole('authenticator')
  await owner.query('SET ROLE authenticated')
  await owner.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ role: 'authenticated', sub: OWNER, workspace_id: WS }),
  ])

  const made = await owner.query<{ id: string }>(
    `SELECT (p).id FROM (SELECT api.create_project('Moved notebooks') p) x`,
  )

  project = made.rows[0].id
})

afterAll(async () => {
  await owner.end()
  await migrator.end()
})

async function rpc<T>(sql: string, values: unknown[] = []): Promise<T> {
  const { rows } = await owner.query<{ r: T }>(`SELECT ${sql} AS r`, values)

  return rows[0].r
}

describe('notebooks and data files in a lab move', () => {
  let moveId = ''
  let experimentId = ''
  let sampleIdentifier = ''

  it('saves the other kinds first, then hands each file to the runner in turn', async () => {
    const move = await rpc<{ id: string }>(
      'to_jsonb(api.create_lab_move($1, $2))',
      ['Old ELN', project],
    )

    moveId = move.id
    await rpc('api.add_lab_move_items($1, $2::jsonb)', [
      moveId,
      JSON.stringify([
        { kind: 'samples', key: 's:1', name: 'Serum 1', oldId: 'OLD-S1' },
        {
          kind: 'notebooks',
          key: 'n:1',
          name: 'Bench notes.eln',
          fileRecordId: FILE_A,
          sha256: 'ABC123',
          recordedApprovals: 'Witnessed in Old ELN by J. Smith',
        },
        {
          kind: 'datafiles',
          key: 'd:1',
          name: 'Plate reads.csv',
          importFileId: FILE_B,
          sha256: 'def456',
        },
      ]),
    ])

    await expect(
      rpc('api.add_lab_move_items($1, $2::jsonb)', [
        moveId,
        JSON.stringify([{ kind: 'notebooks', key: 'n:2', name: 'No file' }]),
      ]),
    ).rejects.toThrow(/fileRecordId/)

    await rpc('api.start_lab_move($1)', [moveId])

    // The runner can't take a file while records are still waiting.
    expect(await rpc('api.lab_move_next_file($1)', [moveId])).toBeNull()

    const batch = await rpc<{ done: number; remaining: number; files: number }>(
      'api.run_lab_move_batch($1, 500)',
      [moveId],
    )

    expect(batch).toMatchObject({ done: 1, remaining: 2, files: 2 })

    const next = await rpc<{ id: string; kind: string; projectId: string }>(
      'api.lab_move_next_file($1)',
      [moveId],
    )

    expect(next).toMatchObject({
      kind: 'notebooks',
      projectId: project,
      fileRecordId: FILE_A,
      source: 'Old ELN',
    })

    const ids = await rpc<Record<string, string>>(
      'api.lab_move_old_ids($1, $2)',
      [moveId, ['old-s1', 'NOPE']],
    )

    sampleIdentifier = ids['old-s1'] ?? ''
    expect(Object.keys(ids)).toEqual(['old-s1'])
    expect(sampleIdentifier).toMatch(/^SMP-/)

    const experiment = await owner.query<{ id: string }>(
      `SELECT (r).id FROM (SELECT api.create_record($1, 'experiment', 'Bench notes') r) x`,
      [project],
    )

    experimentId = experiment.rows[0].id
    await rpc('api.finish_lab_move_file($1, $2::jsonb)', [
      next.id,
      JSON.stringify({ recordIds: [experimentId], oldIds: ['NB-7'] }),
    ])

    const origin = await migrator.query(
      `SELECT old_id, recorded_approvals FROM api.moved_in_origins WHERE record_id = $1`,
      [experimentId],
    )

    expect(origin.rows).toEqual([
      {
        old_id: 'NB-7',
        recorded_approvals: 'Witnessed in Old ELN by J. Smith',
      },
    ])

    const alias = await migrator.query(
      `SELECT alias FROM api.record_aliases WHERE record_id = $1`,
      [experimentId],
    )

    expect(alias.rows).toEqual([{ alias: 'NB-7' }])

    const data = await rpc<{ id: string; kind: string }>(
      'api.lab_move_next_file($1)',
      [moveId],
    )

    expect(data.kind).toBe('datafiles')
    await rpc('api.finish_lab_move_file($1, $2::jsonb)', [
      data.id,
      JSON.stringify({
        error: 'The file has 4,000 rows; a data file brings 3,000 at most.',
      }),
    ])

    const done = await rpc<{
      status: string
      failed: Array<{ kind: string; error: string }>
    }>('api.get_lab_move($1)', [moveId])

    expect(done.status).toBe('done')
    expect(done.failed).toMatchObject([
      { kind: 'datafiles', error: expect.stringMatching(/3,000/) },
    ])
    expect(await rpc('api.lab_move_next_file($1)', [moveId])).toBeNull()
  })

  it('knows a file an earlier move brought in by its name and bytes', async () => {
    const known = await rpc<Array<{ key: string; target: { id: string } }>>(
      `api.lab_move_already_in('Old ELN', ARRAY['notebooks'])`,
    )

    expect(known).toEqual([
      {
        key: 'notebooks:file:bench notes.eln:abc123',
        target: {
          kind: 'existing',
          id: experimentId,
          label: 'Bench notes.eln',
        },
      },
    ])
  })

  it('archives the experiments a notebook brought in on undo', async () => {
    await rpc('api.undo_lab_move($1)', [moveId])
    await rpc('api.run_lab_move_batch($1, 500)', [moveId])

    const record = await migrator.query<{ archived: boolean }>(
      `SELECT archived_at IS NOT NULL AS archived FROM api.records WHERE id = $1`,
      [experimentId],
    )

    expect(record.rows[0].archived).toBe(true)

    const alias = await migrator.query(
      `SELECT 1 FROM api.record_aliases WHERE record_id = $1`,
      [experimentId],
    )

    expect(alias.rowCount).toBe(0)

    const move = await rpc<{ status: string }>('api.get_lab_move($1)', [moveId])

    expect(move.status).toBe('undone')
  })
})
