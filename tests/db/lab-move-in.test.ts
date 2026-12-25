import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

const OWNER = 'move-owner'
const SCIENTIST = 'move-scientist'
const JANE = 'move-jane'
const WS = '00000000-0000-4000-8000-0000000004b1'
const SITE = '00000000-0000-4000-8000-0000000004b2'
const ROOM = '00000000-0000-4000-8000-0000000004b3'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Array<Client> = []

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `INSERT INTO internal.user (id, name, email, "emailVerified") VALUES
      ('${OWNER}', 'Move Owner', 'move-owner@sheetbase.test', true),
      ('${SCIENTIST}', 'Move Scientist', 'move-scientist@sheetbase.test', true),
      ('${JANE}', 'Jane Smith', 'j.smith@uni.example', true)`,
  )
  await migrator.query(
    `INSERT INTO api.workspaces (id, slug, name) VALUES ('${WS}', 'move-in-ws', 'Move in') ON CONFLICT (id) DO NOTHING`,
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES
      ('${WS}', '${OWNER}', 'owner'),
      ('${WS}', '${SCIENTIST}', 'scientist'),
      ('${WS}', '${JANE}', 'scientist')
     ON CONFLICT (workspace_id, user_id) DO NOTHING`,
  )
  await migrator.query(
    `INSERT INTO api.storage_sites (id, workspace_id, name, code) VALUES ('${SITE}', '${WS}', 'Main site', 'MAIN')`,
  )
  await migrator.query(
    `INSERT INTO api.storage_rooms (id, workspace_id, site_id, name, code) VALUES ('${ROOM}', '${WS}', '${SITE}', 'Lab 1', 'L1')`,
  )
})

afterAll(async () => {
  for (const client of clients) await client.end()
  await migrator.end()
})

async function asUser(userId: string): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await client.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({
      role: 'authenticated',
      sub: userId,
      workspace_id: WS,
      session_id: `move-${userId}`,
    }),
  ])

  return client
}

const place = ['Freezer A (-80)', 'R2', 'Box 5']

const ITEMS = [
  {
    kind: 'people',
    key: 'p:#1',
    name: 'Jane Smith',
    email: 'J.Smith@uni.example',
  },
  {
    kind: 'people',
    key: 'p:#2',
    name: 'A. Patel',
    email: 'old.postdoc@uni.example',
  },
  {
    kind: 'storage',
    key: 'st:#1',
    name: 'Freezer A (-80) › R2 › Box 5',
    storagePlace: place,
  },
  { kind: 'projects', key: 'pr:hek', name: 'HEK expression', oldId: 'PRJ-7' },
  {
    kind: 'samples',
    key: 's:lg 00012',
    name: 'HEK293 p12 pellet',
    oldId: 'LG-00012',
    type: { kind: 'new', label: 'Cell pellet' },
    quantity: { value: 500, unit: 'uL' },
    storagePlace: [...place, 'A1'],
    project: { kind: 'moved', key: 'pr:hek' },
    firstMadeOn: '2019-04-03',
    firstMadeBy: { kind: 'moved', key: 'p:#1' },
    recordedApprovals: 'Approved in LabGuru by J. Smith on 4 Apr 2019',
  },
  {
    kind: 'samples',
    key: 's:lg 00013',
    name: 'HEK293 p12 lysate',
    oldId: 'LG-00013',
    storagePlace: [...place, 'A2'],
    project: { kind: 'moved', key: 'pr:hek' },
    madeFrom: { kind: 'moved', key: 's:lg 00012' },
    firstMadeBy: { kind: 'moved', key: 'p:#2' },
  },
  {
    kind: 'samples',
    key: 's:lg 00099',
    name: 'Off the edge',
    oldId: 'LG-00099',
    storagePlace: ['Freezer A (-80)', 'R2', 'Box 6', 'Z30'],
    project: { kind: 'moved', key: 'pr:hek' },
  },
  {
    kind: 'materials',
    key: 'm:#1',
    name: 'Trypsin-EDTA',
    oldId: 'RG-1',
    quantity: { value: 100, unit: 'mL' },
    project: { kind: 'moved', key: 'pr:hek' },
  },
]

let moveId = ''

describe('moving a lab in', () => {
  it('is for owners and admins only', async () => {
    const scientist = await asUser(SCIENTIST)

    await expect(
      scientist.query(`SELECT api.create_lab_move('LabGuru', NULL, $1)`, [
        ROOM,
      ]),
    ).rejects.toThrow()
  })

  it('takes checked items while it is a draft, in order', async () => {
    const owner = await asUser(OWNER)

    const { rows } = await owner.query<{
      id: string
      status: string
      left_out_count: number
      already_in_count: number
    }>(
      `SELECT (m).id, (m).status, (m).left_out_count, (m).already_in_count
         FROM (SELECT api.create_lab_move('LabGuru', NULL, $1, 2, 1) m) x`,
      [ROOM],
    )

    moveId = rows[0].id
    // Rows the check left out on purpose are kept apart from failures.
    expect(rows[0]).toMatchObject({
      status: 'draft',
      left_out_count: 2,
      already_in_count: 1,
    })

    const added = await owner.query<{ r: { added: number; total: number } }>(
      `SELECT api.add_lab_move_items($1, $2::jsonb) r`,
      [moveId, JSON.stringify(ITEMS)],
    )

    expect(added.rows[0].r).toEqual({
      added: ITEMS.length,
      total: ITEMS.length,
    })
    await expect(
      owner.query(`SELECT api.add_lab_move_items($1, $2::jsonb)`, [
        moveId,
        JSON.stringify([{ kind: 'samples', key: 'x' }]),
      ]),
    ).rejects.toThrow(/needs a kind, a key and a name/)
  })

  it('saves in short batches, and one failed item does not stop the rest', async () => {
    const owner = await asUser(OWNER)

    await owner.query(`SELECT api.start_lab_move($1)`, [moveId])

    const first = await owner.query<{
      r: { done: number; remaining: number; status: string }
    }>(`SELECT api.run_lab_move_batch($1, 3) r`, [moveId])

    expect(first.rows[0].r).toMatchObject({
      done: 3,
      remaining: 5,
      status: 'running',
    })

    const rest = await owner.query<{
      r: { done: number; failed: number; remaining: number; status: string }
    }>(`SELECT api.run_lab_move_batch($1) r`, [moveId])

    expect(rest.rows[0].r).toMatchObject({
      done: 4,
      failed: 1,
      remaining: 0,
      status: 'done',
    })

    const move = await owner.query<{
      r: { failed: Array<{ oldId: string; error: string }> }
    }>(`SELECT api.get_lab_move($1) r`, [moveId])

    expect(move.rows[0].r.failed).toMatchObject([{ oldId: 'LG-00099' }])
    expect(move.rows[0].r.failed[0].error).toMatch(/outside box/)

    const latest = await owner.query<{ r: { id: string } }>(
      `SELECT api.get_lab_move(NULL) r`,
    )

    expect(latest.rows[0].r.id).toBe(moveId)
  })

  it('keeps old IDs findable and the old system’s history as history', async () => {
    const { rows } = await migrator.query<{
      identifier: string
      created_by_user_id: string
      project: string
      alias: string
      first_made_on: string | null
      first_made_by_name: string | null
      first_made_by_user_id: string | null
      recorded_approvals: string | null
      position: string | null
      sample_type: string | null
    }>(
      `SELECT r.identifier, r.created_by_user_id, p.title AS project, a.alias,
              o.first_made_on::text, o.first_made_by_name, o.first_made_by_user_id, o.recorded_approvals,
              sp.label AS position, r.properties->>'sampleType' AS sample_type
         FROM api.records r
         JOIN api.moved_in_origins o ON o.record_id = r.id
         LEFT JOIN api.projects p ON p.id = r.project_id
         LEFT JOIN api.record_aliases a ON a.record_id = r.id
         LEFT JOIN api.storage_positions sp ON sp.occupied_record_id = r.id
        WHERE r.workspace_id = $1 AND r.kind = 'sample'
        ORDER BY a.alias`,
      [WS],
    )

    expect(rows).toHaveLength(2)
    expect(rows[0]).toMatchObject({
      alias: 'LG-00012',
      created_by_user_id: OWNER,
      project: 'HEK expression',
      first_made_on: '2019-04-03',
      first_made_by_name: 'Jane Smith',
      first_made_by_user_id: JANE,
      recorded_approvals: 'Approved in LabGuru by J. Smith on 4 Apr 2019',
      position: 'A1',
      sample_type: 'Cell pellet',
    })
    expect(rows[1]).toMatchObject({
      alias: 'LG-00013',
      first_made_by_name: 'A. Patel',
      first_made_by_user_id: null,
      position: 'A2',
    })
  })

  it('never makes a person without an account a member, and signs nothing', async () => {
    const members = await migrator.query(
      `SELECT count(*)::int AS n FROM api.workspace_memberships WHERE workspace_id = $1`,
      [WS],
    )

    expect(members.rows[0].n).toBe(3)

    const users = await migrator.query(
      `SELECT count(*)::int AS n FROM internal.user WHERE email = 'old.postdoc@uni.example'`,
    )

    expect(users.rows[0].n).toBe(0)
  })

  it('links a sample to the one it was made from', async () => {
    const { rows } = await migrator.query<{
      link_type: string
      parent: string
    }>(
      `SELECT l.link_type, t.title AS parent
         FROM api.record_links l
         JOIN api.records s ON s.id = l.source_record_id
         JOIN api.records t ON t.id = l.target_record_id
        WHERE s.workspace_id = $1 AND s.title = 'HEK293 p12 lysate'`,
      [WS],
    )

    expect(rows).toEqual([
      { link_type: 'upstream', parent: 'HEK293 p12 pellet' },
    ])
  })

  it('tells a re-run what is already in, by old ID, email and name', async () => {
    const owner = await asUser(OWNER)

    const { rows } = await owner.query<{
      r: Array<{
        key: string
        target: { kind: string; id?: string; label: string }
      }>
    }>(`SELECT api.lab_move_already_in('LabGuru', NULL) r`)

    const known = new Map<
      string,
      Array<{ kind: string; id?: string; label: string }>
    >()

    for (const { key, target } of rows[0].r)
      known.set(key, [...(known.get(key) ?? []), target])

    expect(known.get('samples:id:lg 00012')).toMatchObject([
      { kind: 'existing', label: 'HEK293 p12 pellet' },
    ])
    expect(known.get('projects:id:prj 7')).toMatchObject([
      { kind: 'existing', label: 'HEK expression' },
    ])
    // A member, by email and by name, however the export spelled the email.
    expect(known.get('people:email:j.smith@uni.example')).toEqual([
      { kind: 'existing', id: JANE, label: 'Jane Smith' },
    ])
    expect(known.get('people:name:move owner')).toEqual([
      { kind: 'existing', id: OWNER, label: 'Move Owner' },
    ])
    // A person without an account stays a name.
    expect(known.get('people:name:a. patel')).toEqual([
      { kind: 'former-member', label: 'A. Patel' },
    ])
    // Items with an old ID are found by it, not by name.
    expect(known.has('samples:name:hek293 p12 pellet')).toBe(false)

    const samples = await owner.query<{ r: Array<{ key: string }> }>(
      `SELECT api.lab_move_already_in('LabGuru', ARRAY['samples']) r`,
    )

    expect(samples.rows[0].r.map((m) => m.key).sort()).toEqual([
      'samples:id:lg 00012',
      'samples:id:lg 00013',
    ])
  })

  it('matches an item without an old ID by name, only from the same source', async () => {
    const owner = await asUser(OWNER)

    const { rows } = await owner.query<{ id: string }>(
      `SELECT (m).id FROM (SELECT api.create_lab_move('LabGuru', NULL, $1) m) x`,
      [ROOM],
    )

    const second = rows[0].id

    await owner.query(`SELECT api.add_lab_move_items($1, $2::jsonb)`, [
      second,
      JSON.stringify([
        { kind: 'projects', key: 'pr:#1', name: 'Antibody panel' },
      ]),
    ])
    await owner.query(`SELECT api.start_lab_move($1)`, [second])
    await owner.query(`SELECT api.run_lab_move_batch($1)`, [second])

    const same = await owner.query<{ r: Array<{ key: string }> }>(
      `SELECT api.lab_move_already_in('labguru', ARRAY['projects']) r`,
    )

    expect(same.rows[0].r.map((m) => m.key)).toContain(
      'projects:name:antibody panel',
    )

    const other = await owner.query<{ r: Array<{ key: string }> }>(
      `SELECT api.lab_move_already_in('Benchling', ARRAY['projects']) r`,
    )

    expect(other.rows[0].r.map((m) => m.key)).not.toContain(
      'projects:name:antibody panel',
    )

    // Undo this one so the rest of the file sees only the first move.
    await owner.query(`SELECT api.undo_lab_move($1)`, [second])
    await owner.query(`SELECT api.run_lab_move_batch($1)`, [second])
  })

  it('undoes by archiving, keeps what someone changed, and keeps every audit entry', async () => {
    const owner = await asUser(OWNER)

    const before = await migrator.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM api.change_events WHERE workspace_id = $1`,
      [WS],
    )

    await migrator.query(
      `UPDATE api.records SET metadata_version = metadata_version + 1 WHERE workspace_id = $1 AND title = 'Trypsin-EDTA'`,
      [WS],
    )

    const started = await owner.query<{ r: { status: string } }>(
      `SELECT api.undo_lab_move($1) r`,
      [moveId],
    )

    // Undo runs in the background in short batches, like saving.
    expect(started.rows[0].r.status).toBe('undoing')

    const batch = await owner.query<{
      r: { undone: number; kept: number; remaining: number; status: string }
    }>(`SELECT api.run_lab_move_batch($1) r`, [moveId])

    expect(batch.rows[0].r).toMatchObject({
      undone: 2,
      kept: 2,
      remaining: 0,
      status: 'undone',
    })

    const { rows } = await owner.query<{
      r: {
        undone_count: number
        kept: Array<{ name: string; reason: string }>
      }
    }>(`SELECT api.get_lab_move($1) r`, [moveId])

    // The project stays too, because the kept material is still in it.
    expect(rows[0].r.kept).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'Trypsin-EDTA',
          reason: 'changed since it moved in',
        }),
        expect.objectContaining({
          name: 'HEK expression',
          reason: 'has work in it',
        }),
      ]),
    )
    expect(rows[0].r.undone_count).toBe(2)

    const records = await migrator.query<{
      title: string
      archived: boolean
      aliases: number
    }>(
      `SELECT r.title, r.archived_at IS NOT NULL AS archived,
              (SELECT count(*)::int FROM api.record_aliases a WHERE a.record_id = r.id) AS aliases
         FROM api.records r WHERE r.workspace_id = $1 ORDER BY r.title`,
      [WS],
    )

    expect(records.rows).toEqual([
      { title: 'HEK293 p12 lysate', archived: true, aliases: 0 },
      { title: 'HEK293 p12 pellet', archived: true, aliases: 0 },
      { title: 'Trypsin-EDTA', archived: false, aliases: 1 },
    ])

    const positions = await migrator.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM api.storage_positions WHERE workspace_id = $1 AND occupied_record_id IS NOT NULL`,
      [WS],
    )

    expect(positions.rows[0].n).toBe(0)

    const after = await migrator.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM api.change_events WHERE workspace_id = $1`,
      [WS],
    )

    expect(after.rows[0].n).toBeGreaterThan(before.rows[0].n)

    const again = await owner.query<{ r: unknown[] }>(
      `SELECT api.lab_move_already_in('LabGuru', ARRAY['samples']) r`,
    )

    expect(again.rows[0].r).toEqual([])
  })
  it('refuses a project the person can’t add to', async () => {
    const closed = '00000000-0000-4000-8000-0000000004b9'

    await migrator.query(
      `INSERT INTO api.projects (id, workspace_id, key, title) VALUES ($1, $2, 'CLOSED', 'Closed project')`,
      [closed, WS],
    )
    await migrator.query(
      `DELETE FROM api.project_access WHERE project_id = $1`,
      [closed],
    )

    const owner = await asUser(OWNER)

    await expect(
      owner.query(`SELECT api.create_lab_move('LabGuru', $1, $2)`, [
        closed,
        ROOM,
      ]),
    ).rejects.toMatchObject({ code: '42501' })

    const { rows } = await owner.query<{ id: string }>(
      `SELECT (m).id FROM (SELECT api.create_lab_move('LabGuru', NULL, $1) m) x`,
      [ROOM],
    )

    await expect(
      owner.query(`SELECT api.add_lab_move_items($1, $2::jsonb)`, [
        rows[0].id,
        JSON.stringify([
          {
            kind: 'samples',
            key: 's:closed',
            name: 'Tube for a closed project',
            project: { kind: 'existing', id: closed },
          },
        ]),
      ]),
    ).rejects.toMatchObject({ code: '42501' })
  })
})
