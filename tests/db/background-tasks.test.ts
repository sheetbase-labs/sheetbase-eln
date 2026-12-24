import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { grantProjectAccess, prepareTestDatabase } from './helpers'

const WS = '00000000-0000-4000-8000-0000000005c1'
const PROJ = '00000000-0000-4000-8000-0000000005c2'
const PROJ_B = '00000000-0000-4000-8000-0000000005c3'
const OWNER = 'bgtask-owner'
const VIEWER = 'bgtask-viewer'
const OTHER = 'bgtask-other'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function asUser(userId: string): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await client.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ role: 'authenticated', sub: userId, workspace_id: WS }),
  ])

  return client
}

interface Sample {
  id: string
  metadata_version: number
}

async function samples(client: Client, count: number): Promise<Sample[]> {
  const rows = Array.from({ length: count }, (_, i) => ({
    title: `Bulk sample ${i}`,
    sampleType: 'lysate',
    storageLocation: `Freezer ${i}`,
  }))

  const { rows: made } = await client.query<Sample>(
    'SELECT * FROM api.register_samples($1, $2::jsonb)',
    [PROJ, JSON.stringify(rows)],
  )

  return made
}

const items = (list: Sample[]) =>
  JSON.stringify(list.map((s) => ({ id: s.id, version: s.metadata_version })))

interface Progress {
  state: string
  total: number
  done: number
  failed: number
  remaining: number
}

async function start(
  client: Client,
  kind: string,
  list: Sample[],
  params: Record<string, unknown> = {},
): Promise<string> {
  const { rows } = await client.query<{ r: { id: string } }>(
    `SELECT api.start_background_task($1, $2::jsonb, $3::jsonb, 'sample') AS r`,
    [kind, items(list), JSON.stringify(params)],
  )

  return rows[0].r.id
}

async function runAll(client: Client, taskId: string): Promise<Progress> {
  let last: Progress

  do {
    const { rows } = await client.query<{ r: Progress }>(
      'SELECT api.run_background_task_batch($1, 2) AS r',
      [taskId],
    )

    last = rows[0].r
  } while (last.state === 'running' && last.remaining > 0)

  return last
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `INSERT INTO internal.user (id, name, email, "emailVerified") VALUES
      ('${OWNER}', 'Bg Owner', 'bgtask-owner@sheetbase.test', true),
      ('${VIEWER}', 'Bg Viewer', 'bgtask-viewer@sheetbase.test', true),
      ('${OTHER}', 'Bg Other', 'bgtask-other@sheetbase.test', true);
     INSERT INTO api.workspaces (id, slug, name) VALUES ('${WS}', 'bgtask', 'Background tasks');
     INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES
      ('${WS}', '${OWNER}', 'owner'),
      ('${WS}', '${VIEWER}', 'viewer'),
      ('${WS}', '${OTHER}', 'owner');
     INSERT INTO api.projects (id, workspace_id, key, title, lead_user_id) VALUES
      ('${PROJ}', '${WS}', 'bgt-a', 'Bulk A', '${OWNER}'),
      ('${PROJ_B}', '${WS}', 'bgt-b', 'Bulk B', '${OWNER}')`,
  )
  await grantProjectAccess(migrator, {
    workspaceId: WS,
    projectId: PROJ,
    userId: OTHER,
    canView: true,
    canEdit: true,
  })
  await grantProjectAccess(migrator, {
    workspaceId: WS,
    projectId: PROJ,
    userId: VIEWER,
    canView: true,
    canEdit: false,
  })
})

afterAll(async () => {
  for (const client of clients) await client.end()
  await migrator.end()
})

describe('background tasks', () => {
  it('archives many records in short batches and counts them', async () => {
    const owner = await asUser(OWNER)
    const list = await samples(owner, 5)
    const task = await start(owner, 'archive', list)

    const first = await owner.query<{ r: Progress }>(
      'SELECT api.run_background_task_batch($1, 2) AS r',
      [task],
    )

    expect(first.rows[0].r).toMatchObject({
      state: 'running',
      done: 2,
      remaining: 3,
    })

    const last = await runAll(owner, task)

    expect(last).toMatchObject({ state: 'done', total: 5, done: 5, failed: 0 })

    const archived = await owner.query(
      `SELECT count(*)::int AS n FROM api.records WHERE id = ANY($1) AND archived_at IS NOT NULL`,
      [list.map((s) => s.id)],
    )

    expect(archived.rows[0].n).toBe(5)

    // Each record keeps its own audit entry, as if archived one by one.
    const events = await owner.query(
      `SELECT count(*)::int AS n FROM api.sample_events WHERE record_id = ANY($1) AND operation = 'archive'`,
      [list.map((s) => s.id)],
    )

    expect(events.rows[0].n).toBe(5)
  })

  it('refuses a record someone changed after it was picked, then retries it', async () => {
    const owner = await asUser(OWNER)
    const other = await asUser(OTHER)
    const list = await samples(owner, 3)

    await other.query(
      `SELECT api.edit_sample($1, $2, 'Renamed meanwhile', NULL, NULL, NULL)`,
      [list[1].id, list[1].metadata_version],
    )

    const task = await start(owner, 'archive', list)

    expect(await runAll(owner, task)).toMatchObject({
      state: 'done',
      done: 2,
      failed: 1,
    })

    const { rows } = await owner.query<{
      r: { failures: Array<{ category: string; canRetry: boolean }> }
    }>('SELECT api.get_background_task($1) AS r', [task])

    expect(rows[0].r.failures).toMatchObject([
      { category: 'stale_version', canRetry: true },
    ])

    const retry = await owner.query<{ r: { id: string; total: number } }>(
      'SELECT api.retry_background_task($1) AS r',
      [task],
    )

    expect(retry.rows[0].r.total).toBe(1)
    expect(await runAll(owner, retry.rows[0].r.id)).toMatchObject({
      state: 'done',
      done: 1,
    })
  })

  it('undoes a finished task, and refuses a record changed since', async () => {
    const owner = await asUser(OWNER)
    const other = await asUser(OTHER)
    const list = await samples(owner, 3)
    const task = await start(owner, 'archive', list)

    await runAll(owner, task)

    const undo = await owner.query<{ r: { id: string } }>(
      'SELECT api.undo_background_task($1) AS r',
      [task],
    )

    // Somebody restores and edits one before the undo runs.
    const { rows: current } = await owner.query<Sample>(
      'SELECT id, metadata_version FROM api.records WHERE id = $1',
      [list[0].id],
    )

    await other.query('SELECT api.restore_sample($1, $2, NULL)', [
      list[0].id,
      current[0].metadata_version,
    ])

    const result = await runAll(owner, undo.rows[0].r.id)

    expect(result).toMatchObject({ state: 'done', done: 2, failed: 1 })

    const back = await owner.query(
      `SELECT count(*)::int AS n FROM api.records WHERE id = ANY($1) AND archived_at IS NULL`,
      [list.map((s) => s.id)],
    )

    expect(back.rows[0].n).toBe(3)
    await expect(
      owner.query('SELECT api.undo_background_task($1)', [task]),
    ).rejects.toMatchObject({ code: 'SB004' })
  })

  it('moves experiments to a project and back', async () => {
    const owner = await asUser(OWNER)

    const made = await Promise.all(
      [0, 1, 2].map(async (i) => {
        const { rows } = await owner.query<Sample>(
          `SELECT * FROM api.create_record($1, 'experiment', $2, 'draft', ARRAY[]::text[], '{}'::jsonb)`,
          [PROJ, `Bulk experiment ${i}`],
        )

        return rows[0]
      }),
    )

    const task = await start(owner, 'move_project', made, {
      project_id: PROJ_B,
    })

    expect(await runAll(owner, task)).toMatchObject({ done: 3, failed: 0 })

    const moved = await owner.query(
      `SELECT count(*)::int AS n FROM api.records WHERE id = ANY($1) AND project_id = $2`,
      [made.map((s) => s.id), PROJ_B],
    )

    expect(moved.rows[0].n).toBe(3)

    const undo = await owner.query<{ r: { id: string } }>(
      'SELECT api.undo_background_task($1) AS r',
      [task],
    )

    await runAll(owner, undo.rows[0].r.id)

    const home = await owner.query(
      `SELECT count(*)::int AS n FROM api.records WHERE id = ANY($1) AND project_id = $2`,
      [made.map((s) => s.id), PROJ],
    )

    expect(home.rows[0].n).toBe(3)
  })

  it('stops between batches and leaves the rest alone', async () => {
    const owner = await asUser(OWNER)
    const list = await samples(owner, 5)
    const task = await start(owner, 'archive', list)

    await owner.query('SELECT api.run_background_task_batch($1, 2)', [task])
    await owner.query('SELECT api.stop_background_task($1)', [task])

    const last = await runAll(owner, task)

    expect(last).toMatchObject({ state: 'stopped', done: 2, remaining: 3 })

    const archived = await owner.query(
      `SELECT count(*)::int AS n FROM api.records WHERE id = ANY($1) AND archived_at IS NOT NULL`,
      [list.map((s) => s.id)],
    )

    expect(archived.rows[0].n).toBe(2)
  })

  it('applies the starter’s rights to every record', async () => {
    const owner = await asUser(OWNER)
    const viewer = await asUser(VIEWER)
    const list = await samples(owner, 2)

    await expect(start(viewer, 'archive', list)).rejects.toMatchObject({
      code: '42501',
    })
  })

  it('keeps a task private to the person who started it', async () => {
    const owner = await asUser(OWNER)
    const other = await asUser(OTHER)
    const list = await samples(owner, 2)
    const task = await start(owner, 'archive', list)

    await expect(
      other.query('SELECT api.get_background_task($1)', [task]),
    ).rejects.toMatchObject({ code: 'SB036' })
    await expect(
      other.query('SELECT api.stop_background_task($1)', [task]),
    ).rejects.toMatchObject({ code: 'SB036' })
    await expect(
      other.query('SELECT api.run_background_task_batch($1, 5)', [task]),
    ).rejects.toMatchObject({ code: 'SB036' })

    const listed = await other.query<{ r: Array<{ id: string }> }>(
      'SELECT api.list_background_tasks() AS r',
    )

    expect(listed.rows[0].r.map((t) => t.id)).not.toContain(task)
    expect(
      (
        await other.query('SELECT 1 FROM api.background_tasks WHERE id = $1', [
          task,
        ])
      ).rowCount,
    ).toBe(0)
  })

  it('lists a record it can’t find instead of dropping it', async () => {
    const owner = await asUser(OWNER)
    const list = await samples(owner, 1)

    const { rows } = await owner.query<{ r: { id: string } }>(
      `SELECT api.start_background_task('archive', $1::jsonb, '{}', 'sample') AS r`,
      [
        JSON.stringify([
          { id: list[0].id },
          { id: '00000000-0000-4000-8000-0000000fffff' },
        ]),
      ],
    )

    expect(await runAll(owner, rows[0].r.id)).toMatchObject({
      done: 1,
      failed: 1,
    })
  })

  it('refuses a task with nothing in it or an unknown kind', async () => {
    const owner = await asUser(OWNER)

    await expect(
      owner.query(`SELECT api.start_background_task('archive', '[]')`),
    ).rejects.toMatchObject({ code: '22023' })
    await expect(
      owner.query(`SELECT api.start_background_task('delete', '[{"id":"x"}]')`),
    ).rejects.toMatchObject({ code: '22023' })
  })

  it('keeps an export: progress, a stop, the file for its starter only', async () => {
    const owner = await asUser(OWNER)
    const other = await asUser(OTHER)

    await owner.query(
      `SELECT * FROM api.create_record($1, 'experiment', 'Export me', 'draft', ARRAY[]::text[], '{}'::jsonb)`,
      [PROJ],
    )

    const { rows } = await owner.query(
      `SELECT api.start_background_export($1) AS r`,
      [PROJ],
    )

    const id = rows[0].r.id

    expect(rows[0].r).toMatchObject({ state: 'queued' })

    const progress = await owner.query(
      `SELECT api.report_background_export($1, 1) AS r`,
      [id],
    )

    expect(progress.rows[0].r).toMatchObject({ state: 'running', done: 1 })

    await expect(
      owner.query(`SELECT api.background_export_file($1)`, [id]),
    ).rejects.toMatchObject({ code: 'SB036' })

    await owner.query(
      `SELECT api.finish_background_export($1, 'key/1', 'P1 Export', 1234, NULL)`,
      [id],
    )

    const got = await owner.query(`SELECT api.get_background_task($1) AS r`, [
      id,
    ])

    expect(got.rows[0].r).toMatchObject({
      state: 'done',
      result: { ready: true, name: 'P1 Export', bytes: 1234 },
    })

    const file = await owner.query(
      `SELECT api.background_export_file($1) AS r`,
      [id],
    )

    expect(file.rows[0].r).toMatchObject({ key: 'key/1' })

    await expect(
      other.query(`SELECT api.background_export_file($1)`, [id]),
    ).rejects.toMatchObject({ code: 'SB036' })
    await expect(
      owner.query(`SELECT api.finish_background_export($1, 'x', 'x', 1)`, [id]),
    ).rejects.toMatchObject({ code: 'SB004' })
  })

  it('ends a stopped export with no file and a failed one with its reason', async () => {
    const owner = await asUser(OWNER)

    const first = (
      await owner.query(`SELECT api.start_background_export($1) AS r`, [PROJ])
    ).rows[0].r.id

    await owner.query(`SELECT api.report_background_export($1, 0)`, [first])
    await owner.query(`SELECT api.stop_background_task($1)`, [first])

    const stopped = await owner.query(
      `SELECT api.report_background_export($1, 0) AS r`,
      [first],
    )

    expect(stopped.rows[0].r.state).toBe('stopping')
    await owner.query(
      `SELECT api.finish_background_export($1, NULL, NULL, NULL, NULL)`,
      [first],
    )
    expect(
      (await owner.query(`SELECT api.get_background_task($1) AS r`, [first]))
        .rows[0].r,
    ).toMatchObject({ state: 'stopped', result: null })

    const second = (
      await owner.query(`SELECT api.start_background_export($1) AS r`, [PROJ])
    ).rows[0].r.id

    await owner.query(
      `SELECT api.finish_background_export($1, NULL, NULL, NULL, 'Boom')`,
      [second],
    )
    expect(
      (await owner.query(`SELECT api.get_background_task($1) AS r`, [second]))
        .rows[0].r,
    ).toMatchObject({ state: 'done', result: { ready: false, error: 'Boom' } })
  })

  it('keeps an export file a week, then lists only that file for removal and keeps the task', async () => {
    const owner = await asUser(OWNER)

    const id = (
      await owner.query(`SELECT api.start_background_export($1) AS r`, [PROJ])
    ).rows[0].r.id

    await owner.query(`SELECT api.report_background_export($1, 1)`, [id])
    await owner.query(
      `SELECT api.finish_background_export($1, 'exp/key-1', 'P1 Old', 10, NULL)`,
      [id],
    )

    const fresh = await owner.query(`SELECT api.get_background_task($1) AS r`, [
      id,
    ])

    expect(fresh.rows[0].r.result).toMatchObject({
      ready: true,
      expired: false,
    })

    const stillKept = await migrator.query(
      `SELECT task_id FROM internal.expired_background_export_files(50) WHERE task_id = $1`,
      [id],
    )

    expect(stillKept.rows).toEqual([])

    await migrator.query(
      `UPDATE api.background_tasks SET result_expires_at = now() - interval '1 minute' WHERE id = $1`,
      [id],
    )

    const due = await migrator.query(
      `SELECT task_id, storage_key FROM internal.expired_background_export_files(50)`,
    )

    expect(due.rows).toContainEqual({ task_id: id, storage_key: 'exp/key-1' })

    // Past its week the file is refused even before the sweep reaches it.
    await expect(
      owner.query(`SELECT api.background_export_file($1)`, [id]),
    ).rejects.toMatchObject({ code: 'SB036' })

    const wrong = await migrator.query(
      `SELECT internal.mark_background_export_deleted($1, 'some/other/key') AS ok`,
      [id],
    )

    expect(wrong.rows[0].ok).toBe(false)

    const marked = await migrator.query(
      `SELECT internal.mark_background_export_deleted($1, 'exp/key-1') AS ok`,
      [id],
    )

    expect(marked.rows[0].ok).toBe(true)

    const after = await owner.query(`SELECT api.get_background_task($1) AS r`, [
      id,
    ])

    expect(after.rows[0].r).toMatchObject({
      state: 'done',
      result: { ready: false, expired: true },
    })
    expect(
      (
        await migrator.query(
          `SELECT 1 FROM internal.expired_background_export_files(50) WHERE task_id = $1`,
          [id],
        )
      ).rows,
    ).toEqual([])
  })
})
