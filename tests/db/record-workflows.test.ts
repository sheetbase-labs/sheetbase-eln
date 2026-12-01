/**
 * Record workflows: the built-in workflows are today's statuses and review
 * rules, a kind follows its own workflow before the workspace default, every
 * status has a category, and only roles given the Workflows settings area may
 * manage workflows.
 */
import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { statusCategory } from '#/lib/record-workflows'
import type { RecordWorkflow } from '#/lib/record-workflows'

import { expectDenied, prepareTestDatabase, setActorJwt } from './helpers'

const WS = '00000000-0000-4000-8000-0000007f0001'
const OTHER_WS = '00000000-0000-4000-8000-0000007f0002'
const PROJECT = '00000000-0000-4000-8000-0000007f0003'
const OWNER = 'rw-owner'
const ADMIN = 'rw-admin'
const SCIENTIST = 'rw-scientist'
const OUTSIDER = 'rw-outsider'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(userId: string, workspaceId = WS) {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await setActorJwt(client, userId, workspaceId)

  return client
}

async function workflow(userId: string, kind: string, workspaceId = WS) {
  const c = await actor(userId, workspaceId)

  const { rows } = await c.query<{ w: RecordWorkflow }>(
    'SELECT api.record_workflow($1) AS w',
    [kind],
  )

  return rows[0].w
}

const keys = (w: RecordWorkflow) => w.statuses.map((s) => s.key)

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
      ('${OWNER}', 'Owner', 'rw-owner@test.invalid', true),
      ('${ADMIN}', 'Admin', 'rw-admin@test.invalid', true),
      ('${SCIENTIST}', 'Scientist', 'rw-scientist@test.invalid', true),
      ('${OUTSIDER}', 'Outsider', 'rw-outsider@test.invalid', true);
    INSERT INTO api.workspaces(id, slug, name) VALUES
      ('${WS}', 'rw-ws', 'Record workflows'), ('${OTHER_WS}', 'rw-other', 'Other lab');
    INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
      ('${WS}', '${OWNER}', 'owner'), ('${WS}', '${ADMIN}', 'admin'),
      ('${WS}', '${SCIENTIST}', 'scientist'), ('${OTHER_WS}', '${OUTSIDER}', 'owner');
    INSERT INTO api.projects(id, workspace_id, key, title) VALUES ('${PROJECT}', '${WS}', 'RWF', 'Workflows');
  `)
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
  await migrator.end()
})

describe('built-in workflows are today’s statuses', () => {
  it('gives an unregulated lab’s experiments optional review and Complete', async () => {
    const w = await workflow(SCIENTIST, 'experiment')

    expect(w.source).toBe('built_in')
    expect(keys(w)).toEqual([
      'draft',
      'in_progress',
      'on_hold',
      'returned',
      'in_review',
      'approved',
      'completed',
    ])
    expect(w.needsReview).toBe(false)
    expect(w.needsSignature).toBe(false)
    expect(w.statuses.find((s) => s.isInitial)?.key).toBe('draft')
    expect(
      Object.fromEntries(w.statuses.map((s) => [s.key, s.setBy])),
    ).toMatchObject({
      in_review: 'review',
      returned: 'return',
      approved: 'approval',
      completed: null,
    })
  })

  it('makes a regulated lab finish experiments only through review', async () => {
    await migrator.query(
      `INSERT INTO api.workspace_settings (workspace_id, regulated_lab, review_workflow_config, created_by_user_id)
       VALUES ($1, true, '{"workflow":"controlled-scientific-review","minReviewers":1}', $2)
       ON CONFLICT (workspace_id) DO UPDATE SET regulated_lab = true, review_workflow_config = excluded.review_workflow_config`,
      [WS, OWNER],
    )

    try {
      const w = await workflow(SCIENTIST, 'experiment')

      expect(w.preset).toBe('regulated')
      expect(w.needsReview).toBe(true)
      expect(w.needsSignature).toBe(true)
      expect(keys(w)).not.toContain('completed')
    } finally {
      await migrator.query(
        `UPDATE api.workspace_settings SET regulated_lab = false, review_workflow_config = '{}' WHERE workspace_id = $1`,
        [WS],
      )
    }
  })

  it('keeps reports, protocols and templates on their own statuses', async () => {
    expect(keys(await workflow(SCIENTIST, 'report'))).toEqual([
      'draft',
      'in_review',
      'approved',
      'published',
      'archived',
    ])
    expect(keys(await workflow(SCIENTIST, 'protocol_template'))).toEqual([
      'draft',
      'under_review',
      'active',
    ])
    expect(keys(await workflow(SCIENTIST, 'notebook_template'))).toEqual([
      'draft',
      'validated',
    ])
  })

  it('refuses samples, materials, files and kinds the workspace lacks', async () => {
    for (const kind of ['sample', 'material', 'file', 'no_such_kind']) {
      const c = await actor(SCIENTIST)
      await expectDenied(
        c.query('SELECT api.record_workflow($1)', [kind]),
        '22023',
      )
    }
  })
})

describe('a kind follows its own workflow, then the workspace default', () => {
  it('reads the saved workflow in that order', async () => {
    const { rows } = await migrator.query<{ id: string }>(
      `INSERT INTO api.record_workflows (workspace_id, kind, preset, needs_review)
       VALUES ($1, NULL, 'simple', false) RETURNING id`,
      [WS],
    )

    const defaultId = rows[0].id
    await migrator.query(
      `INSERT INTO api.record_workflow_statuses (workspace_id, workflow_id, key, label, category, position, is_initial) VALUES
         ($1, $2, 'to_do', 'To do', 'not_started', 0, true),
         ($1, $2, 'doing', 'Doing', 'active', 1, false),
         ($1, $2, 'done', 'Done', 'done', 2, false),
         ($1, $2, 'dropped', 'Dropped', 'cancelled', 3, false)`,
      [WS, defaultId],
    )

    try {
      const report = await workflow(SCIENTIST, 'report')
      expect(report.source).toBe('workspace')
      expect(keys(report)).toEqual(['to_do', 'doing', 'done', 'dropped'])

      const { rows: own } = await migrator.query<{ id: string }>(
        `INSERT INTO api.record_workflows (workspace_id, kind, preset, needs_review)
         VALUES ($1, 'report', 'reviewed', true) RETURNING id`,
        [WS],
      )

      await migrator.query(
        `INSERT INTO api.record_workflow_statuses (workspace_id, workflow_id, key, label, category, position, is_initial, set_by) VALUES
           ($1, $2, 'draft', 'Draft', 'not_started', 0, true, NULL),
           ($1, $2, 'in_review', 'With QA', 'in_review', 1, false, 'review'),
           ($1, $2, 'approved', 'Signed off', 'done', 2, false, 'approval')`,
        [WS, own[0].id],
      )
      const ownReport = await workflow(SCIENTIST, 'report')
      expect(ownReport.source).toBe('kind')
      expect(ownReport.needsReview).toBe(true)
      expect(ownReport.statuses.map((s) => s.label)).toEqual([
        'Draft',
        'With QA',
        'Signed off',
      ])

      // Another kind still follows the default.
      expect((await workflow(SCIENTIST, 'experiment')).source).toBe('workspace')
      // Another workspace sees none of it.
      expect((await workflow(OUTSIDER, 'report', OTHER_WS)).source).toBe(
        'built_in',
      )
      const other = await actor(OUTSIDER, OTHER_WS)

      const { rows: seen } = await other.query(
        'SELECT id FROM api.record_workflows UNION ALL SELECT workflow_id FROM api.record_workflow_statuses',
      )

      expect(seen).toEqual([])
    } finally {
      await migrator.query(
        'DELETE FROM api.record_workflows WHERE workspace_id = $1',
        [WS],
      )
    }
  })

  it('refuses a status from another workspace and a second starting status', async () => {
    const { rows } = await migrator.query<{ id: string }>(
      `INSERT INTO api.record_workflows (workspace_id, kind) VALUES ($1, 'report') RETURNING id`,
      [WS],
    )

    try {
      await expect(
        migrator.query(
          `INSERT INTO api.record_workflow_statuses (workspace_id, workflow_id, key, label, category, position)
           VALUES ($1, $2, 'draft', 'Draft', 'not_started', 0)`,
          [OTHER_WS, rows[0].id],
        ),
      ).rejects.toThrow(/workspace/)
      await migrator.query(
        `INSERT INTO api.record_workflow_statuses (workspace_id, workflow_id, key, label, category, position, is_initial)
         VALUES ($1, $2, 'draft', 'Draft', 'not_started', 0, true)`,
        [WS, rows[0].id],
      )
      await expect(
        migrator.query(
          `INSERT INTO api.record_workflow_statuses (workspace_id, workflow_id, key, label, category, position, is_initial)
           VALUES ($1, $2, 'idea', 'Idea', 'not_started', 1, true)`,
          [WS, rows[0].id],
        ),
      ).rejects.toThrow(/uq_record_workflow_statuses_initial/)
      await expect(
        migrator.query(
          `INSERT INTO api.record_workflows (workspace_id, kind) VALUES ($1, 'sample')`,
          [WS],
        ),
      ).rejects.toThrow(/chk_record_workflows_kind/)
      await expect(
        migrator.query(
          `INSERT INTO api.record_workflows (workspace_id, kind, needs_signature) VALUES ($1, 'study', true)`,
          [WS],
        ),
      ).rejects.toThrow(/chk_record_workflows_signature_needs_review/)
    } finally {
      await migrator.query(
        'DELETE FROM api.record_workflows WHERE workspace_id = $1',
        [WS],
      )
    }
  })
})

describe('every record status has a category', () => {
  const statuses: Array<[string, string]> = [
    ['experiment', 'draft'],
    ['experiment', 'in_progress'],
    ['experiment', 'on_hold'],
    ['experiment', 'returned'],
    ['experiment', 'in_review'],
    ['experiment', 'approved'],
    ['experiment', 'completed'],
    ['report', 'published'],
    ['report', 'archived'],
    ['protocol_template', 'under_review'],
    ['protocol_template', 'active'],
    ['notebook_template', 'validated'],
    ['study', 'cancelled'],
    ['study', 'something_new'],
    ['sample', 'available'],
    ['material', 'quarantined'],
  ]

  it('reads the same category in the app and the database', async () => {
    let n = 0

    for (const [kind, status] of statuses) {
      n += 1
      await migrator.query(
        `INSERT INTO api.records (workspace_id, project_id, kind, identifier, title, status, created_by_user_id)
         VALUES ($1, $2, $3, $4, $4, $5, $6)`,
        [WS, PROJECT, kind, `RWF-${n}`, status, OWNER],
      )
    }
    // Read as the migrator: the records sit in a project nobody was given.

    const { rows } = await migrator.query<{
      kind: string
      status: string
      status_category: string | null
    }>(
      `SELECT r.kind, r.status, api.status_category(r) AS status_category
         FROM api.records r WHERE r.identifier LIKE 'RWF-%'`,
    )

    expect(rows).toHaveLength(statuses.length)

    for (const row of rows) {
      expect(
        statusCategory(row.kind, row.status),
        `src/lib/record-workflows.ts statusCategory and internal.record_status_category disagree on ${row.kind} ${row.status}`,
      ).toBe(row.status_category)
    }

    expect(
      Object.fromEntries(
        rows.map((r) => [`${r.kind}:${r.status}`, r.status_category]),
      ),
    ).toMatchObject({
      'experiment:returned': 'active',
      'experiment:approved': 'done',
      'protocol_template:active': 'done',
      'study:something_new': 'active',
      'sample:available': null,
    })
  })
})

describe('who may manage workflows', () => {
  async function canManage(userId: string) {
    return (await workflow(userId, 'experiment')).canManage
  }

  it('lets owners and admins manage them and nobody else by default', async () => {
    expect(await canManage(OWNER)).toBe(true)
    expect(await canManage(ADMIN)).toBe(true)
    expect(await canManage(SCIENTIST)).toBe(false)
  })

  it('lets an owner give the area to another role, and take it back', async () => {
    const owner = await actor(OWNER)
    await owner.query(
      `SELECT api.set_settings_access($1, 'workflows', 'scientist', 'manage')`,
      [WS],
    )
    expect(await canManage(SCIENTIST)).toBe(true)
    await owner.query(
      `SELECT api.set_settings_access($1, 'workflows', 'admin', 'none')`,
      [WS],
    )
    expect(await canManage(ADMIN)).toBe(false)
    await owner.query(
      `SELECT api.set_settings_access($1, 'workflows', 'scientist', 'none')`,
      [WS],
    )
    await owner.query(
      `SELECT api.set_settings_access($1, 'workflows', 'admin', 'manage')`,
      [WS],
    )
    expect(await canManage(SCIENTIST)).toBe(false)
    expect(await canManage(ADMIN)).toBe(true)
  })

  it('refuses a scientist who tries to grant themselves the area', async () => {
    const scientist = await actor(SCIENTIST)
    await expectDenied(
      scientist.query(
        `SELECT api.set_settings_access($1, 'workflows', 'scientist', 'manage')`,
        [WS],
      ),
      'SB056',
    )
  })

  it('gives tables no direct writes to anyone', async () => {
    const owner = await actor(OWNER)
    await expectDenied(
      owner.query(
        `INSERT INTO api.record_workflows (workspace_id, kind) VALUES ($1, 'report')`,
        [WS],
      ),
      '42501',
    )
  })
})
