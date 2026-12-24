import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { getPool } from '#/db/pool.server'
import { readChangeEvents, subscribeToChangeEvents } from '#/lib/sse-subscribe'
import type { ChangeEventWire } from '#/lib/sse-events'

import { migratorUrl, prepareTestDatabase } from './helpers'

const WS = '00000000-0000-4000-8000-000000000d0a'
const WS_B = '00000000-0000-4000-8000-000000000d0b'
const PROJ = '00000000-0000-4000-8000-000000000d1a'
const PROJ_B = '00000000-0000-4000-8000-000000000d1b'
const PROJ_R = '00000000-0000-4000-8000-000000000d1c'
const OWNER = 'sse-owner'
const OWNER_B = 'sse-owner-b'
const SCIENTIST = 'sse-scientist'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Array<Client> = []

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())

  await migrator.query(
    `INSERT INTO internal.user (id, name, email, "emailVerified") VALUES
      ('${OWNER}', 'SSE Owner', 'sse@sheetbase.test', true),
      ('${OWNER_B}', 'SSE Owner B', 'sse-b@sheetbase.test', true),
      ('${SCIENTIST}', 'SSE Scientist', 'sse-sci@sheetbase.test', true)`,
  )
  await migrator.query(
    `INSERT INTO api.workspaces (id, slug, name) VALUES
      ('${WS}', 'sse-ws', 'SSE WS'),
      ('${WS_B}', 'sse-ws-b', 'SSE WS B')`,
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES
      ('${WS}', '${OWNER}', 'owner'),
      ('${WS_B}', '${OWNER_B}', 'owner'),
      ('${WS}', '${SCIENTIST}', 'scientist')`,
  )
  await migrator.query(
    `INSERT INTO api.projects (id, workspace_id, key, title, lead_user_id) VALUES
      ('${PROJ}', '${WS}', 'sse-proj', 'SSE Project', '${OWNER}'),
      ('${PROJ_B}', '${WS_B}', 'sse-proj-b', 'SSE Project B', '${OWNER_B}'),
      ('${PROJ_R}', '${WS}', 'sse-proj-r', 'SSE Restricted', '${OWNER}')`,
  )
  // Explicit access rules: PROJ is open to both users, PROJ_R only to OWNER.
  await migrator.query(
    `INSERT INTO api.project_access(workspace_id, project_id, user_id, access_level, granted_by_user_id, can_view, can_edit, can_review, can_manage)
     VALUES
      ('${WS}', '${PROJ}', '${OWNER}', 'owner', '${OWNER}', true, true, true, true),
      ('${WS}', '${PROJ}', '${SCIENTIST}', 'viewer', '${OWNER}', true, false, false, false),
      ('${WS}', '${PROJ_R}', '${OWNER}', 'owner', '${OWNER}', true, true, true, true),
      ('${WS_B}', '${PROJ_B}', '${OWNER_B}', 'owner', '${OWNER_B}', true, true, true, true)
     ON CONFLICT DO NOTHING`,
  )
})

afterAll(async () => {
  for (const client of clients) await client.end()
  await migrator.end()
})

function claims(userId: string, workspaceId: string): string {
  return JSON.stringify({
    sub: userId,
    workspace_id: workspaceId,
    role: 'authenticated',
  })
}

async function asAuthenticated(
  userId: string,
  workspaceId: string,
): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await client.query("SELECT set_config('request.jwt.claims', $1, false)", [
    claims(userId, workspaceId),
  ])
  return client
}

async function rpc<T = Record<string, unknown>>(
  client: Client,
  call: string,
): Promise<T> {
  const { rows } = await client.query<{ result: T }>(
    `SELECT to_jsonb(api.${call}) AS result`,
  )
  return rows[0].result as T
}

async function createRecord(
  client: Client,
  title: string,
  proj: string,
): Promise<{ record: { id: string }; blocks: Array<{ id: string }> }> {
  return rpc(
    client,
    `create_record_with_blocks(
      '${proj}'::uuid, 'experiment', '${title}',
      'draft', ARRAY[]::text[],
      '[{"type":"checklist","payload":{"items":[]},"order":1}]'::jsonb)`,
  )
}

describe('LIVE-002 readChangeEvents — replay', () => {
  it('returns workspace-scoped events after a cursor, in order, with earliestAvailableSeq', async () => {
    const owner = await asAuthenticated(OWNER, WS)
    const a = await createRecord(owner, 'Replay A', PROJ)
    const b = await createRecord(owner, 'Replay B', PROJ)

    const full = await readChangeEvents(WS, OWNER, 0, 100, migratorUrl())
    expect(full.events.length).toBeGreaterThan(0)
    expect(full.earliestAvailableSeq).toBeGreaterThan(0)
    const seqs = full.events.map((e) => e.sequence)
    for (let i = 1; i < seqs.length; i++) {
      expect(seqs[i]).toBeGreaterThan(seqs[i - 1])
    }
    expect(full.events.every((e) => e.workspaceId === WS)).toBe(true)

    const firstSeq = full.events[0].sequence
    const after = await readChangeEvents(
      WS,
      OWNER,
      firstSeq,
      100,
      migratorUrl(),
    )
    expect(after.events.every((e) => e.sequence > firstSeq)).toBe(true)
    expect(after.events.some((e) => e.entityUuid === b.record.id)).toBe(true)

    const sample = after.events[0]
    expect(sample).toMatchObject({
      workspaceId: WS,
      entityType: expect.any(String),
      operation: expect.any(String),
    })
    expect(sample).not.toHaveProperty('workspace_id')
  })

  it('reports hasMore when the bound is hit', async () => {
    const owner = await asAuthenticated(OWNER, WS)

    await createRecord(owner, 'Bound 1', PROJ)
    await createRecord(owner, 'Bound 2', PROJ)
    await createRecord(owner, 'Bound 3', PROJ)
    const replay = await readChangeEvents(WS, OWNER, 0, 4, migratorUrl())
    expect(replay.events).toHaveLength(4)
    expect(replay.hasMore).toBe(true)
  })

  it('does not return events from another workspace', async () => {
    const ownerB = await asAuthenticated(OWNER_B, WS_B)
    await createRecord(ownerB, 'Other ws', PROJ_B)
    const wsReplay = await readChangeEvents(WS, OWNER, 0, 100, migratorUrl())
    expect(wsReplay.events.every((e) => e.workspaceId === WS)).toBe(true)
  })
})

describe('LIVE-002 subscribeToChangeEvents — live delivery', () => {
  it('delivers live events for the workspace via LISTEN/NOTIFY', async () => {
    const owner = await asAuthenticated(OWNER, WS)
    const received: ChangeEventWire[] = []
    const unsub = await subscribeToChangeEvents(
      WS,
      OWNER,
      (e) => {
        received.push(e)
      },
      migratorUrl(),
    )

    await new Promise((r) => setTimeout(r, 100))
    await createRecord(owner, 'Live delivery', PROJ)

    for (let i = 0; i < 20 && received.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 50))
    }
    await unsub()
    expect(received.length).toBeGreaterThan(0)
    expect(received.every((e) => e.workspaceId === WS)).toBe(true)
  })

  it('delivers a burst of thousands of events in order without queueing for connections', async () => {
    const received: ChangeEventWire[] = []
    const unsub = await subscribeToChangeEvents(
      WS_B,
      OWNER_B,
      (e) => {
        received.push(e)
      },
      migratorUrl(),
    )
    // Fifty other people watching the same workspace, each read separately.
    const crowd = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        subscribeToChangeEvents(
          WS_B,
          `sse-crowd-${i}`,
          () => {},
          migratorUrl(),
        ),
      ),
    )
    const pool = getPool(migratorUrl())
    let mostWaiting = 0
    const sampler = setInterval(() => {
      mostWaiting = Math.max(mostWaiting, pool.waitingCount)
    }, 2)

    await new Promise((r) => setTimeout(r, 100))
    // One transaction, so every notification goes out at the commit, as a
    // bulk import does.
    await migrator.query('BEGIN')
    await migrator.query("SELECT set_config('request.jwt.claims', $1, true)", [
      claims(OWNER_B, WS_B),
    ])
    await migrator.query(
      `SELECT internal.emit_change_event($1::uuid, 'project', $2::uuid, 'update', NULL, $2::uuid, '{"burst":true}'::jsonb)
         FROM generate_series(1, 2000)`,
      [WS_B, PROJ_B],
    )
    await migrator.query('COMMIT')

    for (let i = 0; i < 200 && received.length < 2000; i++) {
      await new Promise((r) => setTimeout(r, 50))
    }
    clearInterval(sampler)
    await unsub()
    await Promise.all(crowd.map((stop) => stop()))

    const burst = received.filter(
      (e) => (e.payload as { burst?: boolean }).burst === true,
    )
    expect(burst).toHaveLength(2000)
    const seqs = burst.map((e) => e.sequence)
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
    expect(mostWaiting).toBeLessThanOrEqual(2)
  }, 30_000)

  it('does not deliver notifications from another workspace', async () => {
    const owner = await asAuthenticated(OWNER, WS)
    const ownerB = await asAuthenticated(OWNER_B, WS_B)
    const received: ChangeEventWire[] = []
    const unsub = await subscribeToChangeEvents(
      WS,
      OWNER,
      (e) => {
        received.push(e)
      },
      migratorUrl(),
    )
    await new Promise((r) => setTimeout(r, 100))

    await createRecord(ownerB, 'Isolation other', PROJ_B)

    await createRecord(owner, 'Isolation self', PROJ)
    for (let i = 0; i < 20 && received.length === 0; i++) {
      await new Promise((r) => setTimeout(r, 50))
    }
    await unsub()
    expect(received.length).toBeGreaterThan(0)
    expect(received.every((e) => e.workspaceId === WS)).toBe(true)
  })
})

describe('LIVE-002 change_events_live_read — per-user RLS', () => {
  it('replay hides restricted-project events from users without access', async () => {
    const owner = await asAuthenticated(OWNER, WS)
    const created = await createRecord(owner, 'Restricted replay', PROJ_R)

    const ownerReplay = await readChangeEvents(WS, OWNER, 0, 500, migratorUrl())

    const scientistReplay = await readChangeEvents(
      WS,
      SCIENTIST,
      0,
      500,
      migratorUrl(),
    )

    expect(
      ownerReplay.events.some((e) => e.recordId === created.record.id),
    ).toBe(true)
    expect(
      scientistReplay.events.some((e) => e.recordId === created.record.id),
    ).toBe(false)
    expect(scientistReplay.events.every((e) => e.projectId !== PROJ_R)).toBe(
      true,
    )
  })

  it('live delivery is filtered per subscriber by RLS', async () => {
    const owner = await asAuthenticated(OWNER, WS)
    const ownerSeen: ChangeEventWire[] = []
    const scientistSeen: ChangeEventWire[] = []

    const stopOwner = await subscribeToChangeEvents(
      WS,
      OWNER,
      (e) => {
        ownerSeen.push(e)
      },
      migratorUrl(),
    )

    const stopScientist = await subscribeToChangeEvents(
      WS,
      SCIENTIST,
      (e) => {
        scientistSeen.push(e)
      },
      migratorUrl(),
    )
    await new Promise((r) => setTimeout(r, 100))

    const restricted = await createRecord(owner, 'Restricted live', PROJ_R)

    for (
      let i = 0;
      i < 40 && !ownerSeen.some((e) => e.recordId === restricted.record.id);
      i++
    ) {
      await new Promise((r) => setTimeout(r, 50))
    }

    const open = await createRecord(owner, 'Open live', PROJ)

    for (
      let i = 0;
      i < 40 && !scientistSeen.some((e) => e.recordId === open.record.id);
      i++
    ) {
      await new Promise((r) => setTimeout(r, 50))
    }
    await stopOwner()
    await stopScientist()

    expect(ownerSeen.some((e) => e.recordId === restricted.record.id)).toBe(
      true,
    )
    expect(scientistSeen.some((e) => e.recordId === restricted.record.id)).toBe(
      false,
    )
    expect(scientistSeen.every((e) => e.projectId !== PROJ_R)).toBe(true)
    expect(scientistSeen.some((e) => e.recordId === open.record.id)).toBe(true)
  })
})
