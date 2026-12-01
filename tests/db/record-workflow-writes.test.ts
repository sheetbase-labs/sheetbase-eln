/**
 * Changing record workflows: only roles with the Workflows setting (manage)
 * can write, a view-only role can look, presets and edits move the records
 * that sit in a status that goes away, and taking review or signatures from a
 * regulated lab takes an admin in the app with a reason in the audit log.
 */
import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { RecordWorkflow } from '#/lib/record-workflows'

import {
  expectDenied as denied,
  prepareTestDatabase,
  setActorJwt,
} from './helpers'

const expectDenied = (promise: Promise<unknown>) => denied(promise, '42501')
const expectInvalid = (promise: Promise<unknown>) => denied(promise, '22023')

const WS = '00000000-0000-4000-8000-0000007f1001'
const PROJECT = '00000000-0000-4000-8000-0000007f1003'
const OWNER = 'rww-owner'
const ADMIN = 'rww-admin'
const SCIENTIST = 'rww-scientist'
const REVIEWER = 'rww-reviewer'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(
  userId: string,
  extra: Record<string, unknown> = { session_id: `session-${userId}` },
) {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await setActorJwt(client, userId, WS, extra)

  return client
}

async function token(userId: string) {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE api_client')
  await setActorJwt(client, userId, WS, {
    role: 'api_client',
    credential_id: '00000000-0000-4000-8000-0000007f10c1',
    scopes: ['schema:write', 'lab:read'],
  })

  return client
}

type Written = RecordWorkflow & {
  recordsMoved: number
  moves: { from: string; to: string; count: number }[]
}

const save = async (
  c: Client,
  kind: string | null,
  workflow: unknown,
  extra: {
    version?: number | null
    remap?: unknown
    reason?: string | null
  } = {},
) =>
  (
    await c.query<{ w: Written }>(
      'SELECT api.save_record_workflow($1, $2::jsonb, $3, $4::jsonb, $5) AS w',
      [
        kind,
        JSON.stringify(workflow),
        extra.version ?? null,
        extra.remap ? JSON.stringify(extra.remap) : null,
        extra.reason ?? null,
      ],
    )
  ).rows[0].w

const preset = async (
  c: Client,
  kind: string | null,
  name: string,
  reason: string | null = null,
  remap: unknown = null,
) =>
  (
    await c.query<{ w: Written }>(
      'SELECT api.apply_record_workflow_preset($1, $2, $3::jsonb, $4) AS w',
      [kind, name, remap ? JSON.stringify(remap) : null, reason],
    )
  ).rows[0].w

const read = async (c: Client, kind: string) =>
  (
    await c.query<{ w: RecordWorkflow }>(
      'SELECT api.record_workflow($1) AS w',
      [kind],
    )
  ).rows[0].w

const keys = (w: { statuses: { key: string }[] }) =>
  w.statuses.map((s) => s.key)

let n = 0

async function addRecord(kind: string, status: string) {
  n += 1
  await migrator.query(
    `INSERT INTO api.records (workspace_id, project_id, kind, identifier, title, status, created_by_user_id)
     VALUES ($1, $2, $3, $4, $4, $5, $6)`,
    [WS, PROJECT, kind, `RWW-${n}`, status, OWNER],
  )
}

const statusesOf = async (kind: string) =>
  (
    await migrator.query<{ status: string; n: number }>(
      `SELECT status, count(*)::int AS n FROM api.records WHERE workspace_id = $1 AND kind = $2 GROUP BY status ORDER BY status`,
      [WS, kind],
    )
  ).rows.map((r) => `${r.status}:${r.n}`)

const REPORT_FLOW = {
  statuses: [
    { key: 'draft', label: 'Drafting', category: 'not_started' },
    { label: 'Writing up', category: 'active' },
    { key: 'published', label: 'Published', category: 'done' },
    { key: 'archived', label: 'Archived', category: 'cancelled' },
  ],
  needsReview: false,
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
      ('${OWNER}', 'Owner', 'rww-owner@test.invalid', true),
      ('${ADMIN}', 'Admin', 'rww-admin@test.invalid', true),
      ('${SCIENTIST}', 'Scientist', 'rww-scientist@test.invalid', true),
      ('${REVIEWER}', 'Reviewer', 'rww-reviewer@test.invalid', true);
    INSERT INTO api.workspaces(id, slug, name) VALUES ('${WS}', 'rww-ws', 'Workflow writes');
    INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
      ('${WS}', '${OWNER}', 'owner'), ('${WS}', '${ADMIN}', 'admin'),
      ('${WS}', '${SCIENTIST}', 'scientist'), ('${WS}', '${REVIEWER}', 'reviewer');
    INSERT INTO api.projects(id, workspace_id, key, title) VALUES ('${PROJECT}', '${WS}', 'RWW', 'Workflow writes');
  `)
  await migrator.query(
    `INSERT INTO internal.api_credentials (id, workspace_id, display_prefix, secret_hash, name, scopes, created_by_user_id, kind)
     VALUES ('00000000-0000-4000-8000-0000007f10c1', '${WS}', 'rww', 'hash', 'Token', ARRAY['schema:write'], '${OWNER}', 'service')`,
  )
  for (const id of [OWNER, ADMIN, SCIENTIST, REVIEWER]) {
    await migrator.query(
      `INSERT INTO internal.session(id,token,"userId","expiresAt")
       VALUES ($1,$2,$3,now()+interval '1 hour') ON CONFLICT (id) DO NOTHING`,
      [`session-${id}`, `token-session-${id}`, id],
    )
  }
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
  await migrator.end()
})

describe('who can see and change workflows', () => {
  it('hides the overview and every write from a role without the area', async () => {
    const c = await actor(SCIENTIST)

    await expectDenied(c.query('SELECT api.record_workflow_overview()'))
    await expectDenied(
      c.query(`SELECT api.record_workflow_preview('report', 'simple')`),
    )
    await expectDenied(save(c, 'report', REPORT_FLOW))
    await expectDenied(preset(c, 'report', 'simple'))
    await expectDenied(c.query(`SELECT api.remove_record_workflow('report')`))
    expect((await read(c, 'report')).canManage).toBe(false)
  })

  it('lets owners and admins manage by default', async () => {
    for (const id of [OWNER, ADMIN]) {
      const c = await actor(id)
      const overview = (
        await c.query<{
          o: {
            level: string
            canManage: boolean
            kinds: { kind: string; source: string }[]
          }
        }>('SELECT api.record_workflow_overview() AS o')
      ).rows[0].o

      expect(overview.level).toBe('manage')
      expect(overview.kinds.map((k) => k.kind)).toEqual(
        expect.arrayContaining(['experiment', 'report', 'study']),
      )
      expect(
        overview.kinds.every((k) => k.kind !== 'sample' && k.kind !== 'file'),
      ).toBe(true)
    }
  })

  it('lets a role the owner grants view look but not change', async () => {
    await migrator.query(
      `INSERT INTO api.settings_access(workspace_id, area, role, level) VALUES ($1, 'workflows', 'reviewer', 'view')`,
      [WS],
    )

    const c = await actor(REVIEWER)

    expect(
      (
        await c.query<{ o: { level: string } }>(
          'SELECT api.record_workflow_overview() AS o',
        )
      ).rows[0].o.level,
    ).toBe('view')
    await c.query(`SELECT api.record_workflow_preview('report', 'reviewed')`)
    await expectDenied(save(c, 'report', REPORT_FLOW))
    expect((await read(c, 'report')).canManage).toBe(false)
  })

  it('lets a scientist change workflows once an owner grants manage', async () => {
    const c = await actor(SCIENTIST)

    await expectDenied(save(c, 'report', REPORT_FLOW))
    await migrator.query(
      `INSERT INTO api.settings_access(workspace_id, area, role, level) VALUES ($1, 'workflows', 'scientist', 'manage')`,
      [WS],
    )

    const w = await save(c, 'report', REPORT_FLOW)

    expect(w.source).toBe('kind')
    expect(w.canManage).toBe(true)

    await migrator.query(
      `DELETE FROM api.settings_access WHERE workspace_id = $1 AND area = 'workflows' AND role = 'scientist'`,
      [WS],
    )
    await expectDenied(save(c, 'report', REPORT_FLOW))
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
      [WS],
    )
  })

  it('treats a token as the person it belongs to', async () => {
    const t = await token(ADMIN)

    expect(keys(await save(t, 'report', REPORT_FLOW))).toEqual([
      'draft',
      'writing_up',
      'published',
      'archived',
    ])

    const s = await token(SCIENTIST)

    await expectDenied(save(s, 'report', REPORT_FLOW))
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
      [WS],
    )
  })
})

describe('saving a workflow', () => {
  const admin = () => actor(ADMIN)

  it('stores statuses in order, makes keys, and bumps the version', async () => {
    const c = await admin()
    const first = await save(c, 'report', REPORT_FLOW)

    expect(keys(first)).toEqual([
      'draft',
      'writing_up',
      'published',
      'archived',
    ])
    expect(first.version).toBe(1)
    expect(first.preset).toBe('custom')
    expect(first.statuses.find((s) => s.isInitial)?.key).toBe('draft')
    expect(first.needsReview).toBe(false)
    expect((await read(c, 'report')).statuses.map((s) => s.label)).toEqual([
      'Drafting',
      'Writing up',
      'Published',
      'Archived',
    ])

    const second = await save(c, 'report', {
      ...REPORT_FLOW,
      statuses: [...first.statuses]
        .reverse()
        .map((s) => ({ ...s, isInitial: false }))
        .reverse(),
    })

    expect(second.version).toBe(2)
  })

  it('moves records whose status is no longer listed to the same category', async () => {
    const c = await admin()

    await save(c, 'report', {
      statuses: [
        { key: 'draft', label: 'Draft', category: 'not_started' },
        { key: 'in_review', label: 'In review', category: 'in_review' },
        { key: 'approved', label: 'Approved', category: 'done' },
        { key: 'published', label: 'Published', category: 'done' },
      ],
    })
    await addRecord('report', 'in_review')
    await addRecord('report', 'in_review')
    await addRecord('report', 'approved')

    const w = await save(c, 'report', {
      statuses: [
        { key: 'draft', label: 'To do', category: 'not_started' },
        { key: 'working', label: 'Working', category: 'active' },
        { key: 'published', label: 'Published', category: 'done' },
      ],
    })

    expect(w.recordsMoved).toBe(3)
    expect(w.moves).toEqual(
      expect.arrayContaining([
        { from: 'approved', to: 'published', count: 1 },
        { from: 'in_review', to: 'working', count: 2 },
      ]),
    )
    expect(await statusesOf('report')).toEqual(['published:1', 'working:2'])
  })

  it('moves records where the caller says', async () => {
    const c = await admin()

    await addRecord('report', 'published')

    await save(
      c,
      'report',
      {
        statuses: [
          { key: 'draft', label: 'Draft', category: 'not_started' },
          { key: 'working', label: 'Working', category: 'active' },
          { key: 'finished', label: 'Finished', category: 'done' },
        ],
      },
      { remap: { published: 'working' } },
    )
    expect(await statusesOf('report')).toEqual(['working:4'].concat([]))
    await expectInvalid(
      save(
        c,
        'report',
        {
          statuses: [
            { key: 'draft', label: 'Draft', category: 'not_started' },
            { key: 'finished', label: 'Finished', category: 'done' },
          ],
        },
        { remap: { working: 'nowhere' } },
      ),
    )
  })

  it('refuses a stale version', async () => {
    const c = await admin()
    const current = await read(c, 'report')

    await save(
      c,
      'report',
      { statuses: current.statuses },
      { version: current.version },
    )
    await expect(
      save(
        c,
        'report',
        { statuses: current.statuses },
        { version: current.version },
      ),
    ).rejects.toThrow(/changed by someone else/)
  })

  it.each([
    [
      'no Done status',
      {
        statuses: [
          { label: 'A', category: 'not_started' },
          { label: 'B', category: 'active' },
        ],
      },
      /Done status/,
    ],
    [
      'no Not started status',
      {
        statuses: [
          { label: 'A', category: 'active' },
          { label: 'B', category: 'done' },
        ],
      },
      /Not started/,
    ],
    [
      'one status',
      { statuses: [{ label: 'A', category: 'done' }] },
      /between 2 and 40/,
    ],
    [
      'a bad category',
      {
        statuses: [
          { label: 'A', category: 'nope' },
          { label: 'B', category: 'done' },
        ],
      },
      /category/,
    ],
    [
      'a repeated key',
      {
        statuses: [
          { key: 'a', label: 'A', category: 'not_started' },
          { key: 'a', label: 'B', category: 'done' },
        ],
      },
      /share the key/,
    ],
    [
      'a start that is not Not started',
      {
        statuses: [
          { label: 'A', category: 'not_started' },
          { label: 'B', category: 'done', isInitial: true },
        ],
      },
      /start in a Not started/,
    ],
    [
      'review without review statuses',
      {
        statuses: [
          { label: 'A', category: 'not_started' },
          { label: 'B', category: 'done' },
        ],
        needsReview: true,
      },
      /needs a review needs/,
    ],
    [
      'a signature without a review',
      {
        statuses: [
          { label: 'A', category: 'not_started' },
          { label: 'B', category: 'done' },
        ],
        needsSignature: true,
      },
      /signature needs a review/,
    ],
    [
      'an unknown required field',
      {
        statuses: [
          { label: 'A', category: 'not_started' },
          { label: 'B', category: 'done' },
        ],
        requiredFields: ['colour'],
      },
      /required field/,
    ],
  ])('refuses %s', async (_name, workflow, message) => {
    await expect(save(await admin(), 'report', workflow)).rejects.toThrow(
      message,
    )
  })

  it('refuses samples, files and unknown kinds', async () => {
    const c = await admin()

    await expectInvalid(save(c, 'sample', REPORT_FLOW))
    await expectInvalid(save(c, 'file', REPORT_FLOW))
    await expectInvalid(save(c, 'nonsense', REPORT_FLOW))
  })
})

describe('presets, the default and handing a kind back', () => {
  const admin = () => actor(ADMIN)

  it('starts a kind from Reviewed and keeps the keys records use', async () => {
    const c = await admin()
    const w = await preset(c, 'experiment', 'reviewed')

    expect(w.preset).toBe('reviewed')
    expect(w.needsReview).toBe(true)
    expect(w.needsSignature).toBe(false)
    expect(keys(w)).toEqual([
      'draft',
      'in_progress',
      'on_hold',
      'returned',
      'in_review',
      'approved',
      'cancelled',
    ])
    expect(w.statuses.find((s) => s.key === 'approved')?.setBy).toBe('approval')
  })

  it('previews where records would go before anything changes', async () => {
    const c = await admin()

    for (const s of [
      'draft',
      'draft',
      'in_progress',
      'approved',
      'completed',
    ]) {
      await addRecord('experiment', s)
    }
    await save(c, 'experiment', {
      statuses: [
        { key: 'draft', label: 'Draft', category: 'not_started' },
        { key: 'in_progress', label: 'In progress', category: 'active' },
        { key: 'approved', label: 'Approved', category: 'done' },
        { key: 'completed', label: 'Complete', category: 'done' },
      ],
      needsReview: false,
      needsSignature: false,
    })

    const p = (
      await c.query<{
        p: {
          counts: { key: string; count: number }[]
          moves: { from: string; to: string; count: number; toLabel: string }[]
          needsReason: boolean
          workflow: { statuses: { key: string }[] }
        }
      }>(`SELECT api.record_workflow_preview('experiment', 'simple') AS p`)
    ).rows[0].p

    expect(
      Object.fromEntries(p.counts.map((x) => [x.key, x.count])),
    ).toMatchObject({
      draft: 2,
      in_progress: 1,
      approved: 1,
      completed: 1,
    })
    expect(p.moves).toEqual([
      {
        from: 'approved',
        to: 'completed',
        count: 1,
        fromLabel: 'Approved',
        toLabel: 'Done',
      },
    ])
    expect(p.needsReason).toBe(false)
    // Nothing moved by looking.
    expect(await statusesOf('experiment')).toEqual([
      'approved:1',
      'completed:1',
      'draft:2',
      'in_progress:1',
    ])

    const w = await preset(c, 'experiment', 'simple')

    expect(w.recordsMoved).toBe(1)
    expect(await statusesOf('experiment')).toEqual([
      'completed:2',
      'draft:2',
      'in_progress:1',
    ])
  })

  it('moves records in an archived project too, and only their status', async () => {
    const ARCHIVED = '00000000-0000-4000-8000-0000007f1004'

    await migrator.query(
      `INSERT INTO api.projects(id, workspace_id, key, title) VALUES ($1, $2, 'RWA', 'Old work')`,
      [ARCHIVED, WS],
    )
    await migrator.query(
      `INSERT INTO api.records (workspace_id, project_id, kind, identifier, title, status, created_by_user_id)
       VALUES ($1, $2, 'study', 'RWA-1', 'Old study', 'planned', $3)`,
      [WS, ARCHIVED, OWNER],
    )
    await migrator.query(
      `UPDATE api.projects SET archived_at = now() WHERE id = $1`,
      [ARCHIVED],
    )
    const c = await admin()
    const w = await preset(c, 'study', 'simple')

    expect(w.recordsMoved).toBeGreaterThanOrEqual(1)
    const after = await migrator.query<{ status: string }>(
      `SELECT status FROM api.records WHERE identifier = 'RWA-1'`,
    )

    expect(keys(w)).toContain(after.rows[0].status)
    expect(after.rows[0].status).not.toBe('planned')
    // The guard still holds for every other change, and the bypass is gone.
    await expect(
      migrator.query(
        `UPDATE api.records SET title = 'Renamed' WHERE identifier = 'RWA-1'`,
      ),
    ).rejects.toThrow(/project is archived/)
    await migrator.query(`DELETE FROM api.records WHERE identifier = 'RWA-1'`)
  })

  it('lets a kind follow the workspace default, then hands it back', async () => {
    const c = await admin()

    await preset(c, null, 'simple')
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind = 'study'`,
      [WS],
    )
    expect((await read(c, 'study')).source).toBe('workspace')
    expect(keys(await read(c, 'study'))).toContain('completed')

    await preset(c, 'study', 'reviewed')
    expect((await read(c, 'study')).source).toBe('kind')

    await addRecord('study', 'approved')

    const back = await c.query<{ w: Written }>(
      `SELECT api.remove_record_workflow('study') AS w`,
    )

    expect(back.rows[0].w.source).toBe('workspace')
    expect(back.rows[0].w.moves).toEqual([
      { from: 'approved', to: 'completed', count: 1 },
    ])
    expect(await statusesOf('study')).toEqual(['completed:1'])
    await expectInvalid(c.query(`SELECT api.remove_record_workflow(NULL)`))
  })
})

describe('turning off review or signatures in a regulated lab', () => {
  beforeAll(async () => {
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
      [WS],
    )
    await migrator.query(
      `INSERT INTO api.settings_access(workspace_id, area, role, level) VALUES ($1, 'workflows', 'scientist', 'manage')
       ON CONFLICT DO NOTHING`,
      [WS],
    )
  })

  const events = async () =>
    (
      await migrator.query<{ payload: Record<string, unknown> }>(
        `SELECT payload FROM api.change_events
          WHERE workspace_id = $1 AND entity_type = 'record_workflow' ORDER BY created_at, id`,
        [WS],
      )
    ).rows.map((r) => r.payload)

  it('lets anyone with manage tighten, and only an admin in the app loosen with a reason', async () => {
    const admin = await actor(ADMIN)
    const scientist = await actor(SCIENTIST)

    const signed = await preset(scientist, 'report', 'regulated')

    expect(signed.needsSignature).toBe(true)
    expect(keys(signed)).toContain('signed')

    // A person with manage but not an admin cannot loosen.
    await expect(
      preset(scientist, 'report', 'reviewed', 'we do not need signing'),
    ).rejects.toThrow(/Only an admin/)
    // An admin without a reason cannot.
    await expect(preset(admin, 'report', 'reviewed')).rejects.toThrow(/Say why/)
    await expect(preset(admin, 'report', 'reviewed', 'no')).rejects.toThrow(
      /Say why/,
    )
    // An admin through a token (not in the app) cannot.
    await expect(
      preset(
        await token(ADMIN),
        'report',
        'reviewed',
        'process development only',
      ),
    ).rejects.toThrow(/in the app/)
    // An admin signed in without a session cannot either.
    await expect(
      preset(
        await actor(ADMIN, {}),
        'report',
        'reviewed',
        'process development only',
      ),
    ).rejects.toThrow(/in the app/)
    expect((await read(admin, 'report')).needsSignature).toBe(true)

    // Saving the rules alone is guarded the same way.
    await expect(
      save(admin, 'report', {
        statuses: signed.statuses,
        needsSignature: false,
      }),
    ).rejects.toThrow(/Say why/)

    const loosened = await preset(
      admin,
      'report',
      'reviewed',
      'Process development runs are not GMP',
    )

    expect(loosened.needsSignature).toBe(false)
    expect(loosened.needsReview).toBe(true)

    const logged = (await events()).find((p) => p.guarded === true)

    expect(logged).toMatchObject({
      effect: 'record_workflow',
      kind: 'report',
      preset: 'reviewed',
      needsSignature: false,
      reason: 'Process development runs are not GMP',
    })
  })

  it('does not ask for a reason to tighten or to stay as it is', async () => {
    const admin = await actor(ADMIN)

    await preset(admin, 'report', 'regulated')
    expect((await preset(admin, 'report', 'regulated')).needsSignature).toBe(
      true,
    )
    await preset(admin, 'report', 'reviewed', 'drop signing for this kind')
    await preset(admin, 'report', 'simple')
  })

  it('asks for a reason to hand a reviewed kind back in a regulated lab, and says so in the preview', async () => {
    await migrator.query(
      `INSERT INTO api.workspace_settings (workspace_id, regulated_lab, created_by_user_id)
       VALUES ($1, true, $2) ON CONFLICT (workspace_id) DO UPDATE SET regulated_lab = true`,
      [WS, OWNER],
    )

    try {
      const admin = await actor(ADMIN)
      const scientist = await actor(SCIENTIST)

      await migrator.query(
        `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind IS NULL`,
        [WS],
      )
      await preset(admin, 'report', 'reviewed')

      const previewOf = async (c: Client) =>
        (
          await c.query<{ p: { needsReason: boolean; moves: unknown[] } }>(
            `SELECT api.record_workflow_preview('report') AS p`,
          )
        ).rows[0].p

      expect((await previewOf(admin)).needsReason).toBe(true)

      await expect(
        scientist.query(`SELECT api.remove_record_workflow('report')`),
      ).rejects.toThrow(/Only an admin/)
      await expect(
        admin.query(`SELECT api.remove_record_workflow('report')`),
      ).rejects.toThrow(/Say why/)

      const back = await admin.query<{ w: Written }>(
        `SELECT api.remove_record_workflow('report', NULL, 'Reports are not GMP here') AS w`,
      )

      expect(back.rows[0].w.source).not.toBe('kind')

      // With no workflow of its own, a kind has nothing left to hand back.
      const after = await previewOf(admin)

      expect(after.needsReason).toBe(false)
      expect(after.moves).toEqual([])
    } finally {
      await migrator.query(
        `UPDATE api.workspace_settings SET regulated_lab = false WHERE workspace_id = $1`,
        [WS],
      )
    }
  })

  it('guards a regulated lab’s built-in review on a new default', async () => {
    await migrator.query(
      `INSERT INTO api.workspace_settings (workspace_id, regulated_lab, created_by_user_id)
       VALUES ($1, true, $2) ON CONFLICT (workspace_id) DO UPDATE SET regulated_lab = true`,
      [WS, OWNER],
    )

    try {
      const scientist = await actor(SCIENTIST)
      const admin = await actor(ADMIN)

      await expect(preset(scientist, null, 'simple')).rejects.toThrow(
        /Only an admin/,
      )
      await expect(preset(admin, null, 'simple')).rejects.toThrow(/Say why/)
      expect(
        (await preset(admin, null, 'simple', 'Not a GMP lab after all'))
          .needsReview,
      ).toBe(false)
    } finally {
      await migrator.query(
        `UPDATE api.workspace_settings SET regulated_lab = false WHERE workspace_id = $1`,
        [WS],
      )
    }
  })
})
