/**
 * A lab's own workflow reads by category everywhere the database used to read
 * a word. A lab that renamed its statuses (Backlog, Doing, Shipped) still has
 * records that start in its first status, requests that are accepted and
 * completed into its statuses, reports that follow its rules, a client portal
 * that shows only what its workflow calls finished, and reads (reminders,
 * counts, series) that mean what the lab means. A lab with no workflow of its
 * own sees exactly what it always did.
 */
import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  expectDenied,
  grantProjectAccess,
  prepareTestDatabase,
  setActorJwt,
} from './helpers'

const WS = '00000000-0000-4000-8000-0000007c0001'
const PROJECT = '00000000-0000-4000-8000-0000007c0003'
const CLIENT = '00000000-0000-4000-8000-0000007c0004'
const CLIENT_PROJECT = '00000000-0000-4000-8000-0000007c0005'
const OWNER = 'wc-owner'
const AUTHOR = 'wc-author'
const PEER = 'wc-peer'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []
let owner: Client

async function actor(userId: string) {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await setActorJwt(client, userId, WS)

  return client
}

type Status = [string, string, string, boolean?, string?]

const KANBAN: Status[] = [
  ['backlog', 'Backlog', 'not_started', true],
  ['doing', 'Doing', 'active'],
  ['blocked', 'Blocked', 'active'],
  ['checking', 'Checking', 'in_review', false, 'review'],
  ['shipped', 'Shipped', 'done'],
  ['dropped', 'Dropped', 'cancelled'],
]

async function defineWorkflow(
  kind: string | null,
  statuses: Status[],
  needsReview = false,
) {
  await migrator.query(
    `DELETE FROM api.record_workflows WHERE workspace_id = $1 AND kind IS NOT DISTINCT FROM $2`,
    [WS, kind],
  )

  const { rows } = await migrator.query<{ id: string }>(
    `INSERT INTO api.record_workflows(workspace_id, kind, needs_review, reason_when_backwards)
     VALUES ($1, $2, $3, false) RETURNING id`,
    [WS, kind, needsReview],
  )

  for (const [i, [key, label, category, initial, setBy]] of statuses.entries())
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

async function clearWorkflows() {
  await migrator.query(
    `DELETE FROM api.record_workflows WHERE workspace_id = $1`,
    [WS],
  )
}

async function newRecord(kind: string, status: string, projectId = PROJECT) {
  const id = crypto.randomUUID()

  await migrator.query(
    `INSERT INTO api.records(id, workspace_id, project_id, kind, identifier, title, status, created_by_user_id)
     VALUES ($1, $2, $3, $4, $5, 'A record', $6, $7)`,
    [id, WS, projectId, kind, `WC-${id}`, status, AUTHOR],
  )

  return id
}

async function statusOf(id: string): Promise<string> {
  return (
    await migrator.query<{ status: string }>(
      `SELECT status FROM api.records WHERE id = $1`,
      [id],
    )
  ).rows[0].status
}

async function statusIs(
  kind: string,
  status: string,
  categories: string[],
  builtIn: string[],
): Promise<boolean> {
  return (
    await migrator.query<{ ok: boolean }>(
      `SELECT internal.status_is($1, $2, $3, $4::text[], $5::text[]) AS ok`,
      [WS, kind, status, categories, builtIn],
    )
  ).rows[0].ok
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
      ('${OWNER}', 'Owner', 'wc-owner@test.invalid', true),
      ('${AUTHOR}', 'Author', 'wc-author@test.invalid', true),
      ('${PEER}', 'Peer', 'wc-peer@test.invalid', true);
    INSERT INTO api.workspaces(id, slug, name) VALUES ('${WS}', 'wc-ws', 'Workflow categories');
    INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
      ('${WS}', '${OWNER}', 'owner'),
      ('${WS}', '${AUTHOR}', 'scientist'),
      ('${WS}', '${PEER}', 'scientist');
    INSERT INTO api.projects(id, workspace_id, key, title, lead_user_id) VALUES ('${PROJECT}', '${WS}', 'WCP', 'Categories', '${OWNER}');
    INSERT INTO api.clients(id, workspace_id, code, name) VALUES ('${CLIENT}', '${WS}', 'CL-001', 'Acme');
    INSERT INTO api.projects(id, workspace_id, key, title, lead_user_id, client_id) VALUES ('${CLIENT_PROJECT}', '${WS}', 'WCC', 'For Acme', '${OWNER}', '${CLIENT}');
  `)

  for (const projectId of [PROJECT, CLIENT_PROJECT])
    for (const userId of [OWNER, AUTHOR, PEER])
      await grantProjectAccess(migrator, {
        workspaceId: WS,
        projectId,
        userId,
        canView: true,
        canEdit: true,
        canManage: userId === OWNER,
      })

  owner = await actor(OWNER)
  await owner.query(
    `SELECT api.create_starter_model('trial', 'Trial', 'TRL', null, '[]'::jsonb)`,
  )
  await migrator.query(`SELECT set_config('request.jwt.claims', $1, false)`, [
    JSON.stringify({ sub: OWNER, workspace_id: WS, role: 'authenticated' }),
  ])
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
  await migrator.end()
})

describe('a status counts by the workflow that names it', () => {
  it('reads the lab’s category when its workflow names the status, the built-in word otherwise', async () => {
    await clearWorkflows()
    // No workflow of its own: the built-in words decide, as before.
    expect(await statusIs('report', 'approved', ['done'], ['approved'])).toBe(
      true,
    )
    expect(await statusIs('report', 'draft', ['done'], ['approved'])).toBe(
      false,
    )

    await defineWorkflow('report', KANBAN)
    expect(await statusIs('report', 'shipped', ['done'], ['approved'])).toBe(
      true,
    )
    expect(await statusIs('report', 'doing', ['done'], ['approved'])).toBe(
      false,
    )
    expect(await statusIs('report', 'doing', ['active'], ['in_progress'])).toBe(
      true,
    )
    // A status the workflow does not name (an older record) keeps its old word.
    expect(await statusIs('report', 'approved', ['done'], ['approved'])).toBe(
      true,
    )
    // Another kind is untouched by the report's workflow.
    expect(
      await statusIs('experiment', 'shipped', ['done'], ['approved']),
    ).toBe(false)
  })

  it('lets the lab’s category beat a built-in word it reuses', async () => {
    await defineWorkflow('report', [
      ['draft', 'To do', 'not_started', true],
      ['approved', 'Needs a second look', 'in_review', false, 'review'],
      ['published', 'Out', 'done'],
    ])
    expect(await statusIs('report', 'approved', ['done'], ['approved'])).toBe(
      false,
    )
    expect(
      await statusIs('report', 'approved', ['in_review'], ['in_review']),
    ).toBe(true)
  })

  it('follows the workspace default for a kind with none of its own', async () => {
    await clearWorkflows()
    await defineWorkflow(null, KANBAN)
    expect(await statusIs('report', 'shipped', ['done'], ['approved'])).toBe(
      true,
    )
    expect(
      await statusIs('experiment', 'blocked', ['active'], ['in_progress']),
    ).toBe(true)
    // Samples keep their own stock states.
    expect(await statusIs('sample', 'shipped', ['done'], ['shipped'])).toBe(
      true,
    )
    expect(await statusIs('sample', 'shipped', ['done'], [])).toBe(false)
  })
})

describe('a new record starts in the workflow', () => {
  it('starts in the first status when the workflow does not use draft', async () => {
    await clearWorkflows()
    await defineWorkflow('report', KANBAN)

    const created = await owner.query<{ status: string }>(
      `SELECT status FROM api.create_record($1::uuid, 'report', 'A new report', 'draft', ARRAY[]::text[], '{}'::jsonb)`,
      [PROJECT],
    )

    expect(created.rows[0].status).toBe('backlog')
    expect(await statusOf(await newRecord('report', 'draft'))).toBe('backlog')
  })

  it('leaves a status the workflow names, one that is not “not started”, and other kinds alone', async () => {
    await clearWorkflows()
    await defineWorkflow('report', KANBAN)
    expect(await statusOf(await newRecord('report', 'doing'))).toBe('doing')
    expect(await statusOf(await newRecord('report', 'approved'))).toBe(
      'approved',
    )
    expect(await statusOf(await newRecord('experiment', 'draft'))).toBe('draft')
    expect(await statusOf(await newRecord('sample', 'available'))).toBe(
      'available',
    )
  })

  it('keeps draft when a preset-style workflow names it', async () => {
    await clearWorkflows()
    await defineWorkflow('report', [
      ['draft', 'To do', 'not_started', true],
      ['in_progress', 'Doing', 'active'],
      ['approved', 'Done', 'done'],
    ])
    expect(await statusOf(await newRecord('report', 'draft'))).toBe('draft')
  })

  it('starts a new record in the workspace default when its kind has no workflow', async () => {
    await clearWorkflows()
    await defineWorkflow(null, KANBAN)
    expect(await statusOf(await newRecord('experiment', 'draft'))).toBe(
      'backlog',
    )
  })

  it('keeps a not-started experiment private to its author whatever the lab calls it', async () => {
    await clearWorkflows()
    await defineWorkflow('experiment', KANBAN)

    const id = await newRecord('experiment', 'draft')
    const peer = await actor(PEER)
    const author = await actor(AUTHOR)
    const read = (c: Client) =>
      c.query(`SELECT 1 FROM api.records WHERE id = $1`, [id])

    expect(await statusOf(id)).toBe('backlog')
    expect((await read(peer)).rowCount).toBe(0)
    expect((await read(author)).rowCount).toBe(1)

    await migrator.query(
      `UPDATE api.records SET status = 'doing' WHERE id = $1`,
      [id],
    )
    expect((await read(peer)).rowCount).toBe(1)
  })
})

describe('requests follow the lab’s workflow', () => {
  const REQUESTS: Status[] = [
    ['new', 'New', 'not_started', true],
    ['triage', 'In triage', 'active'],
    ['delivered', 'Delivered', 'done'],
    ['rejected', 'Rejected', 'cancelled'],
  ]

  async function submit(): Promise<string> {
    const author = await actor(AUTHOR)

    return (
      await author.query<{ id: string }>(
        `SELECT id FROM api.submit_request('trial', 'Run a gel', '{}'::jsonb, null, null)`,
      )
    ).rows[0].id
  }

  beforeAll(async () => {
    await owner.query(
      `SELECT api.set_request_form('trial', true, null, ARRAY[$1]::text[])`,
      [OWNER],
    )
  })

  it('starts in the first status, is accepted into the first active one and completed into done', async () => {
    await clearWorkflows()
    await defineWorkflow('trial', REQUESTS)

    const id = await submit()

    expect(await statusOf(id)).toBe('new')
    await owner.query(`SELECT api.decide_request($1, 'accepted', null)`, [id])
    expect(await statusOf(id)).toBe('triage')
    await expect(
      owner.query(`SELECT api.decide_request($1, 'accepted', null)`, [id]),
    ).rejects.toThrow(/already/)
    await owner.query(`SELECT api.decide_request($1, 'completed', 'done')`, [
      id,
    ])
    expect(await statusOf(id)).toBe('delivered')
    await expect(
      owner.query(`SELECT api.decide_request($1, 'declined', null)`, [id]),
    ).rejects.toThrow(/already/)
  })

  it('declines into the cancelled status, straight from new', async () => {
    await clearWorkflows()
    await defineWorkflow('trial', REQUESTS)

    const id = await submit()

    await owner.query(`SELECT api.decide_request($1, 'declined', 'no')`, [id])
    expect(await statusOf(id)).toBe('rejected')
  })

  it('says so when the workflow has no status to move the request to', async () => {
    await clearWorkflows()
    await defineWorkflow(
      'trial',
      REQUESTS.filter(([key]) => key !== 'rejected'),
    )

    const id = await submit()

    await expect(
      owner.query(`SELECT api.decide_request($1, 'declined', null)`, [id]),
    ).rejects.toThrow(/no cancelled status/)
    expect(await statusOf(id)).toBe('new')
  })

  it('does not finish a request around a workflow that needs review', async () => {
    await clearWorkflows()
    await defineWorkflow('trial', REQUESTS, true)

    const id = await submit()

    await expect(
      owner.query(`SELECT api.decide_request($1, 'completed', null)`, [id]),
    ).rejects.toMatchObject({ code: 'SB116' })
    expect(await statusOf(id)).toBe('new')
  })

  it('keeps requested, accepted and completed for a lab with no workflow', async () => {
    await clearWorkflows()

    const id = await submit()

    expect(await statusOf(id)).toBe('requested')
    await owner.query(`SELECT api.decide_request($1, 'accepted', null)`, [id])
    expect(await statusOf(id)).toBe('accepted')
    await owner.query(`SELECT api.decide_request($1, 'completed', null)`, [id])
    expect(await statusOf(id)).toBe('completed')
  })

  it('shows its author a decided request in their work, in the lab’s words', async () => {
    await clearWorkflows()
    await defineWorkflow('trial', REQUESTS)

    const id = await submit()

    await owner.query(`SELECT api.decide_request($1, 'accepted', null)`, [id])

    const author = await actor(AUTHOR)
    const items = await author.query<{ source_id: string; state: string }>(
      `SELECT source_id, state FROM api.my_work_items WHERE source_type = 'request'`,
    )

    expect(items.rows.find((r) => r.source_id === id)).toMatchObject({
      state: 'following',
    })
  })
})

describe('a report’s status follows the workflow', () => {
  async function report() {
    const { rows } = await (
      await actor(AUTHOR)
    ).query<{
      id: string
      record_id: string
    }>(
      `SELECT id, record_id FROM api.create_report_definition($1, 'A report', null, $2)`,
      [WS, PROJECT],
    )

    return { recordId: rows[0].record_id, definitionId: rows[0].id }
  }

  const update = async (definitionId: string, status: string) =>
    (await actor(AUTHOR)).query(
      `SELECT * FROM api.update_report_definition($1, $2, null, null, $3, null, null)`,
      [WS, definitionId, status],
    )

  it('moves to a status of the lab’s workflow, and refuses any other', async () => {
    await clearWorkflows()
    await defineWorkflow('report', KANBAN)

    const { recordId, definitionId } = await report()

    expect(await statusOf(recordId)).toBe('backlog')
    await update(definitionId, 'doing')
    expect(await statusOf(recordId)).toBe('doing')
    await expect(update(definitionId, 'approved')).rejects.toThrow(
      /not a status/,
    )
    expect(await statusOf(recordId)).toBe('doing')
  })

  it('does not finish a report around a workflow that needs review, nor take a status only a review sets', async () => {
    await clearWorkflows()
    await defineWorkflow('report', KANBAN, true)

    const { recordId, definitionId } = await report()

    await update(definitionId, 'doing')
    await expect(update(definitionId, 'shipped')).rejects.toMatchObject({
      code: 'SB116',
    })
    await expect(update(definitionId, 'checking')).rejects.toMatchObject({
      code: 'SB116',
    })
    expect(await statusOf(recordId)).toBe('doing')
  })

  it('keeps the built-in report statuses for a lab with no workflow', async () => {
    await clearWorkflows()

    const { recordId, definitionId } = await report()

    await update(definitionId, 'approved')
    expect(await statusOf(recordId)).toBe('approved')
    await expect(update(definitionId, 'shipped')).rejects.toMatchObject({
      code: 'SB045',
    })
  })
})

describe('the client portal shows only what the workflow calls finished', () => {
  it('shares a finished record, and refuses one the lab’s workflow has not finished', async () => {
    await clearWorkflows()
    await defineWorkflow('experiment', KANBAN)

    const finished = await newRecord('experiment', 'shipped', CLIENT_PROJECT)
    const working = await newRecord('experiment', 'doing', CLIENT_PROJECT)
    const share = (id: string) =>
      owner.query(`SELECT api.share_record_with_client($1, $2)`, [CLIENT, id])

    await share(finished)
    await expect(share(working)).rejects.toMatchObject({ code: '22023' })
  })

  it('does not take the word approved for approval when the lab’s workflow means something else', async () => {
    await clearWorkflows()
    await defineWorkflow('experiment', [
      ['draft', 'To do', 'not_started', true],
      ['approved', 'Awaiting approval', 'in_review', false, 'review'],
      ['signed_off', 'Signed off', 'done'],
    ])

    const waiting = await newRecord('experiment', 'approved', CLIENT_PROJECT)
    const done = await newRecord('experiment', 'signed_off', CLIENT_PROJECT)
    const share = (id: string) =>
      owner.query(`SELECT api.share_record_with_client($1, $2)`, [CLIENT, id])

    await expect(share(waiting)).rejects.toMatchObject({ code: '22023' })
    await share(done)

    const portal = await migrator.query<{ record_id: string }>(
      `SELECT record_id FROM api.client_portal_preview_records($1)`,
      [CLIENT],
    )

    expect(portal.rows.map((r) => r.record_id)).toEqual([done])
  })

  it('still shares an approved record of a lab with no workflow', async () => {
    await clearWorkflows()

    const id = await newRecord('experiment', 'approved', CLIENT_PROJECT)

    await owner.query(`SELECT api.share_record_with_client($1, $2)`, [
      CLIENT,
      id,
    ])
    await expectDenied(
      owner.query(`SELECT api.share_record_with_client($1, $2)`, [
        CLIENT,
        await newRecord('experiment', 'in_progress', CLIENT_PROJECT),
      ]),
      '22023',
    )
  })
})

describe('reports about work read the lab’s categories', () => {
  it('counts experiments by what their status means', async () => {
    await clearWorkflows()
    await defineWorkflow('experiment', KANBAN)
    await migrator.query(
      `DELETE FROM api.records WHERE workspace_id = $1 AND project_id = $2`,
      [WS, PROJECT],
    )
    for (const status of ['backlog', 'doing', 'blocked', 'checking', 'shipped'])
      await newRecord('experiment', status)

    const { rows } = await owner.query<{
      drafts: number
      in_progress: number
      in_review: number
      completed_in_period: number
    }>(
      `SELECT * FROM api.report_project_status($1, $2, now() - interval '1 day', now() + interval '1 day')`,
      [WS, PROJECT],
    )

    expect(rows[0]).toMatchObject({
      drafts: 1,
      in_progress: 2,
      in_review: 1,
    })
  })
})
