/**
 * The record board read: one column per status of a kind's workflow in
 * category order, how many records stand in each and the newest few, only the
 * records the caller may see, and a column of its own for a status the
 * workflow no longer names.
 */
import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  grantProjectAccess,
  prepareTestDatabase,
  setActorJwt,
} from './helpers'

const WS = '00000000-0000-4000-8000-0000007e00b1'
const PROJECT = '00000000-0000-4000-8000-0000007e00b3'
const OTHER_PROJECT = '00000000-0000-4000-8000-0000007e00b4'
const AUTHOR = 'rb-author'
const OUTSIDER = 'rb-outsider'

interface Column {
  key: string
  label: string
  category: string
  count: number
  inWorkflow: boolean
  records: { id: string; status: string; metadataVersion: number }[]
}

interface Board {
  kind: string
  source: string
  columns: Column[]
}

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

async function board(
  c: Client,
  kind: string,
  projectId: string | null = null,
  limit: number | null = null,
) {
  const { rows } = await c.query<{ b: Board }>(
    'SELECT api.record_board($1, $2, $3) AS b',
    [kind, projectId, limit],
  )

  return rows[0].b
}

async function newRecord(
  kind: string,
  status: string,
  project = PROJECT,
  archived = false,
) {
  const id = crypto.randomUUID()

  await migrator.query(
    `INSERT INTO api.records(id, workspace_id, project_id, kind, identifier, title, status, created_by_user_id, archived_at)
     VALUES ($1, $2, $3, $4, $5, 'A record', $6, $7, ${archived ? 'now()' : 'NULL'})`,
    [id, WS, project, kind, `RB-${id}`, status, AUTHOR],
  )

  return id
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
      ('${AUTHOR}', 'Author', 'rb-author@test.invalid', true),
      ('${OUTSIDER}', 'Outsider', 'rb-outsider@test.invalid', true);
    INSERT INTO api.workspaces(id, slug, name) VALUES ('${WS}', 'rb-ws', 'Record board');
    INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
      ('${WS}', '${AUTHOR}', 'scientist'), ('${WS}', '${OUTSIDER}', 'scientist');
    INSERT INTO api.projects(id, workspace_id, key, title) VALUES
      ('${PROJECT}', '${WS}', 'RBA', 'Board A'), ('${OTHER_PROJECT}', '${WS}', 'RBB', 'Board B');
  `)

  for (const project of [PROJECT, OTHER_PROJECT])
    await grantProjectAccess(migrator, {
      workspaceId: WS,
      projectId: project,
      userId: AUTHOR,
      canView: true,
      canEdit: true,
    })
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
  await migrator.end()
})

describe('record_board', () => {
  it('lists the built-in statuses in category order with counts and records', async () => {
    const draft = await newRecord('experiment', 'draft')
    await newRecord('experiment', 'in_progress')
    await newRecord('experiment', 'in_progress')
    await newRecord('experiment', 'approved')

    const b = await board(await actor(), 'experiment')

    expect(b.source).toBe('built_in')
    expect(b.columns.map((c) => c.category)).toEqual([
      'not_started',
      'active',
      'active',
      'active',
      'in_review',
      'done',
      'done',
    ])
    expect(b.columns.map((c) => [c.key, c.count])).toEqual([
      ['draft', 1],
      ['in_progress', 2],
      ['on_hold', 0],
      ['returned', 0],
      ['in_review', 0],
      ['approved', 1],
      ['completed', 0],
    ])
    expect(b.columns[0].records).toMatchObject([
      { id: draft, status: 'draft', metadataVersion: expect.any(Number) },
    ])
  })

  it('follows a lab’s own workflow and keeps a removed status in a column of its own', async () => {
    await migrator.query(
      `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind = 'report'`,
      [WS],
    )

    const { rows } = await migrator.query<{ id: string }>(
      `INSERT INTO api.record_workflows(workspace_id, kind) VALUES ($1, 'report') RETURNING id`,
      [WS],
    )

    for (const [i, [key, label, category, initial]] of (
      [
        ['backlog', 'Backlog', 'not_started', true],
        ['doing', 'Doing', 'active', false],
        ['shipped', 'Shipped', 'done', false],
      ] as const
    ).entries())
      await migrator.query(
        `INSERT INTO api.record_workflow_statuses(workspace_id, workflow_id, key, label, category, position, is_initial)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [WS, rows[0].id, key, label, category, i, initial],
      )

    await newRecord('report', 'doing')
    await newRecord('report', 'in_review')

    const b = await board(await actor(), 'report')

    expect(b.source).toBe('kind')
    expect(b.columns.map((c) => [c.key, c.label, c.count, c.inWorkflow])).toEqual(
      [
        ['backlog', 'Backlog', 0, true],
        ['doing', 'Doing', 1, true],
        ['in_review', 'in_review', 1, false],
        ['shipped', 'Shipped', 0, true],
      ],
    )
  })

  it('caps the records in a column but counts them all', async () => {
    for (let i = 0; i < 3; i++) await newRecord('protocol_template', 'draft')

    const c = await actor()
    const limited = await board(c, 'protocol_template', null, 2)
    const draft = limited.columns.find((col) => col.key === 'draft')

    expect(draft?.count).toBe(3)
    expect(draft?.records).toHaveLength(2)
  })

  it('can be narrowed to a project, and leaves out archived records', async () => {
    await newRecord('notebook_template', 'draft', PROJECT)
    await newRecord('notebook_template', 'draft', OTHER_PROJECT)
    await newRecord('notebook_template', 'draft', PROJECT, true)

    const c = await actor()
    const all = await board(c, 'notebook_template')
    const one = await board(c, 'notebook_template', OTHER_PROJECT)

    expect(all.columns.find((col) => col.key === 'draft')?.count).toBe(2)
    expect(one.columns.find((col) => col.key === 'draft')?.count).toBe(1)
  })

  it('shows only the records the caller may see', async () => {
    const b = await board(await actor(OUTSIDER), 'experiment')

    expect(b.columns.reduce((n, col) => n + col.count, 0)).toBe(0)
  })

  it('refuses a kind with no workflow and an unknown kind', async () => {
    const c = await actor()

    await expect(board(c, 'sample')).rejects.toThrow(/no workflow/)
    await expect(board(c, 'nothing_like_this')).rejects.toThrow(
      /unknown record kind/,
    )
  })
})
