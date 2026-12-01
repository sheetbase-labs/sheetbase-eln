/**
 * Moving records by workflow: a lab's own workflow lets a record move to any of
 * its statuses and enforces the rules (review, signature, reason, required
 * fields); built-in workflows keep today's moves exactly; signed records stay
 * locked; every move sends `record.status_changed`.
 */
import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { grantProjectAccess, prepareTestDatabase, setActorJwt } from './helpers'

const WS = '00000000-0000-4000-8000-0000007e0001'
const PROJECT = '00000000-0000-4000-8000-0000007e0003'
const AUTHOR = 'mv-author'
const OTHER = 'mv-other'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(userId = AUTHOR) {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await setActorJwt(client, userId, WS)

  return client
}

async function newRecord(kind: string, status = 'draft', fields = '{}') {
  const id = crypto.randomUUID()

  await migrator.query(
    `INSERT INTO api.records(id, workspace_id, project_id, kind, identifier, title, status, created_by_user_id, custom_fields)
     VALUES ($1, $2, $3, $4, $5, 'A record', $6, $7, $8::jsonb)`,
    [id, WS, PROJECT, kind, `MV-${id}`, status, AUTHOR, fields],
  )

  return id
}

/** The call is refused, saying why. */
async function expectDenied(promise: Promise<unknown>, why: RegExp) {
  await expect(promise).rejects.toThrow(why)
}

async function snapshot(id: string) {
  const { rows } = await migrator.query<{
    status: string
    metadata_version: number
    category: string
  }>(
    `SELECT r.status, r.metadata_version, internal.record_status_category(r.workspace_id, r.kind, r.status) AS category
       FROM api.records r WHERE r.id = $1`,
    [id],
  )

  return { ...rows[0], metadata_version: Number(rows[0].metadata_version) }
}

async function move(client: Client, id: string, to: string, reason?: string) {
  const { metadata_version } = await snapshot(id)

  return client.query('SELECT status FROM api.move_record($1, $2, $3, $4)', [
    id,
    to,
    metadata_version,
    reason ?? null,
  ])
}

async function defineWorkflow(
  kind: string | null,
  rules: {
    needsReview?: boolean
    reasonWhenBackwards?: boolean
    requiredFields?: string[]
    movedBy?: string
  },
  statuses: [string, string, string, boolean?, string?][],
) {
  await migrator.query(
    `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind IS NOT DISTINCT FROM $2`,
    [WS, kind],
  )

  const { rows } = await migrator.query<{ id: string }>(
    `INSERT INTO api.record_workflows(workspace_id, kind, needs_review, reason_when_backwards, required_fields, moved_by)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
    [
      WS,
      kind,
      rules.needsReview ?? false,
      rules.reasonWhenBackwards ?? true,
      rules.requiredFields ?? [],
      rules.movedBy ?? 'editors',
    ],
  )

  for (const [
    i,
    [key, label, category, initial, setBy],
  ] of statuses.entries()) {
    await migrator.query(
      `INSERT INTO api.record_workflow_statuses(workspace_id, workflow_id, key, label, category, position, is_initial, set_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        WS,
        rows[0].id,
        key,
        label,
        category,
        i,
        initial ?? false,
        setBy ?? null,
      ],
    )
  }
}

const KANBAN: [string, string, string, boolean?, string?][] = [
  ['backlog', 'Backlog', 'not_started', true],
  ['doing', 'Doing', 'active'],
  ['blocked', 'Blocked', 'active'],
  ['checking', 'Checking', 'in_review', false, 'review'],
  ['shipped', 'Shipped', 'done'],
  ['dropped', 'Dropped', 'cancelled'],
]

async function events(id: string) {
  const { rows } = await migrator.query<{ payload: Record<string, string> }>(
    `SELECT payload FROM api.change_events
      WHERE entity_uuid = $1 AND payload->>'effect' = 'status_changed' ORDER BY sequence`,
    [id],
  )

  return rows.map((r) => r.payload)
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
      ('${AUTHOR}', 'Author', 'mv-author@test.invalid', true),
      ('${OTHER}', 'Other', 'mv-other@test.invalid', true);
    INSERT INTO api.workspaces(id, slug, name) VALUES ('${WS}', 'mv-ws', 'Move records');
    INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
      ('${WS}', '${AUTHOR}', 'scientist'), ('${WS}', '${OTHER}', 'scientist');
    INSERT INTO api.projects(id, workspace_id, key, title) VALUES ('${PROJECT}', '${WS}', 'MVR', 'Moves');
  `)

  for (const userId of [AUTHOR, OTHER])
    await grantProjectAccess(migrator, {
      workspaceId: WS,
      projectId: PROJECT,
      userId,
      canView: true,
      canEdit: true,
    })
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
  await migrator.end()
})

describe('a lab’s own workflow', () => {
  it('moves a record through every status with its category at each step', async () => {
    await defineWorkflow('report', {}, KANBAN)
    const c = await actor()
    const id = await newRecord('report', 'backlog')

    for (const [to, category] of [
      ['doing', 'active'],
      ['blocked', 'active'],
      ['doing', 'active'],
      ['shipped', 'done'],
    ] as const) {
      await move(c, id, to, 'because')
      expect(await snapshot(id)).toMatchObject({ status: to, category })
    }

    const sent = await events(id)

    expect(sent.map((p) => p.status)).toEqual([
      'doing',
      'blocked',
      'doing',
      'shipped',
    ])
    expect(sent.at(-1)).toMatchObject({
      category: 'done',
      fromStatus: 'doing',
      fromCategory: 'active',
      workflowSource: 'kind',
    })
  })

  it('refuses a status that only a review sets, and an unknown one', async () => {
    await defineWorkflow('report', {}, KANBAN)
    const c = await actor()
    const id = await newRecord('report', 'doing')

    await expectDenied(move(c, id, 'checking'), /the review sets this status/)
    await expectDenied(move(c, id, 'nowhere'), /not a status of this workflow/)
    expect((await snapshot(id)).status).toBe('doing')
  })

  it('reaches done only through approval when the workflow needs review', async () => {
    await defineWorkflow('report', { needsReview: true }, KANBAN)
    const c = await actor()
    const id = await newRecord('report', 'doing')

    await expectDenied(move(c, id, 'shipped'), /through review/)
    await move(c, id, 'dropped')
    expect((await snapshot(id)).category).toBe('cancelled')
  })

  it('asks for a reason to go back, only when the workflow says so', async () => {
    await defineWorkflow('report', { reasonWhenBackwards: true }, KANBAN)
    const c = await actor()
    const id = await newRecord('report', 'shipped')

    await expectDenied(move(c, id, 'doing'), /reason is required/)
    await move(c, id, 'doing', 'Found a mistake')
    expect(await events(id)).toMatchObject([{ reason: 'Found a mistake' }])

    await defineWorkflow('report', { reasonWhenBackwards: false }, KANBAN)
    await move(c, id, 'shipped')
    await move(c, id, 'backlog')
    expect((await snapshot(id)).status).toBe('backlog')
  })

  it('needs the required fields before a record leaves not started', async () => {
    await defineWorkflow(
      'report',
      { requiredFields: ['title', 'planned_end'] },
      KANBAN,
    )
    const c = await actor()
    const empty = await newRecord('report', 'backlog')
    const filled = await newRecord('report', 'backlog')

    await migrator.query(
      `UPDATE api.records SET planned_end = '2026-12-31' WHERE id = $1`,
      [filled],
    )
    await expectDenied(
      move(c, empty, 'doing'),
      /fill in planned_end before starting/,
    )
    await move(c, filled, 'doing')
    expect((await snapshot(filled)).status).toBe('doing')
  })

  it('lets only the owner, an assignee or a workflow manager move when asked', async () => {
    await defineWorkflow('report', { movedBy: 'owner_assignee' }, KANBAN)
    const id = await newRecord('report', 'backlog')

    await expectDenied(
      move(await actor(OTHER), id, 'doing'),
      /only the owner or assignee/,
    )
    await move(await actor(AUTHOR), id, 'doing')
    expect((await snapshot(id)).status).toBe('doing')
  })

  it('keeps a signed record locked', async () => {
    await defineWorkflow('report', {}, KANBAN)
    const id = await newRecord('report', 'doing')
    const c = await actor()

    const revision = await migrator.query<{ id: string }>(
      `INSERT INTO api.revisions(record_id, workspace_id, structure_version, metadata_version, metadata_snapshot, block_snapshot, reason, created_by_user_id)
       VALUES ($1, $2, 1, 1, '{}'::jsonb, '[]'::jsonb, 'manual', $3) RETURNING id`,
      [id, WS, AUTHOR],
    )

    await migrator.query(
      `UPDATE api.records SET locked_at = now(), locked_by_revision_id = $2 WHERE id = $1`,
      [id, revision.rows[0].id],
    )
    await expectDenied(move(c, id, 'shipped'), /record is locked/)
    expect((await snapshot(id)).status).toBe('doing')
  })

  it('follows the workspace default for kinds without their own', async () => {
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
      [WS],
    )
    await defineWorkflow(null, {}, KANBAN)
    const c = await actor()
    const id = await newRecord('report', 'backlog')

    await move(c, id, 'doing')
    expect(await events(id)).toMatchObject([{ workflowSource: 'workspace' }])
  })

  it('applies the same rules through set_experiment_status and transition_record_status', async () => {
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
      [WS],
    )
    await defineWorkflow('experiment', { needsReview: true }, KANBAN)
    await defineWorkflow('protocol_template', {}, KANBAN)
    const c = await actor()
    const exp = await newRecord('experiment', 'doing')
    const tpl = await newRecord('protocol_template', 'backlog')

    await expectDenied(
      c.query('SELECT api.set_experiment_status($1, $2, $3, $4)', [
        exp,
        (await snapshot(exp)).metadata_version,
        'shipped',
        'done',
      ]),
      /through review/,
    )
    await c.query('SELECT api.transition_record_status($1, $2, $3)', [
      tpl,
      'doing',
      (await snapshot(tpl)).metadata_version,
    ])
    expect((await snapshot(tpl)).status).toBe('doing')
  })
})

describe('built-in workflows keep today’s moves', () => {
  it('moves an experiment only along its fixed transitions', async () => {
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
      [WS],
    )
    const c = await actor()
    const id = await newRecord('experiment', 'in_progress')

    await expectDenied(move(c, id, 'in_review'), /the review sets this status/)
    await move(c, id, 'on_hold', 'Waiting for reagent')
    expect(await snapshot(id)).toMatchObject({
      status: 'on_hold',
      category: 'active',
    })
    await move(c, id, 'in_progress', 'Reagent arrived')
    await move(c, id, 'completed', 'Done')
    expect(await snapshot(id)).toMatchObject({
      status: 'completed',
      category: 'done',
    })
    await expectDenied(
      move(c, id, 'on_hold', 'no'),
      /illegal experiment status transition/,
    )
    expect((await events(id)).map((p) => p.status)).toEqual([
      'on_hold',
      'in_progress',
      'completed',
    ])
  })

  it('refuses kinds that keep their own states', async () => {
    const c = await actor()
    const id = await newRecord('sample', 'available')

    await expectDenied(move(c, id, 'reserved'), /no workflow/)
  })
})

describe('starting an experiment follows its workflow', () => {
  it('starts from a renamed not-started status into the first active one', async () => {
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
      [WS],
    )
    await defineWorkflow('experiment', {}, KANBAN)
    const c = await actor()
    const id = await newRecord('experiment', 'backlog')

    await expectDenied(
      c.query('SELECT api.start_experiment($1, $2)', [
        await newRecord('experiment', 'doing'),
        (await snapshot(id)).metadata_version,
      ]),
      /not-started|stale/,
    )
    await c.query('SELECT api.start_experiment($1, $2)', [
      id,
      (await snapshot(id)).metadata_version,
    ])
    expect((await snapshot(id)).status).toBe('doing')
  })

  it('keeps draft and in_progress for the built-in workflow', async () => {
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
      [WS],
    )
    const c = await actor()
    const id = await newRecord('experiment', 'draft')

    await c.query('SELECT api.start_experiment($1, $2)', [
      id,
      (await snapshot(id)).metadata_version,
    ])
    expect((await snapshot(id)).status).toBe('in_progress')
  })
})
