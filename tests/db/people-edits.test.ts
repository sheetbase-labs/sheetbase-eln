import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  expectDenied,
  grantProjectAccess,
  prepareTestDatabase,
} from './helpers'

const WS = '00000000-0000-4000-8000-00000000b501'
const PROJECT = '00000000-0000-4000-8000-00000000b503'
const RECORD = '00000000-0000-4000-8000-00000000b504'
const OWNER = 'pe-owner'
const AUTHOR = 'pe-author'
const OTHER = 'pe-other'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function as(userId: string): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await client.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({
      sub: userId,
      workspace_id: WS,
      role: 'authenticated',
    }),
  ])

  return client
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())

  for (const id of [OWNER, AUTHOR, OTHER]) {
    await migrator.query(
      `INSERT INTO internal."user" (id, name, email, "emailVerified")
       VALUES ($1, $1, $1 || '@pe.test', true)`,
      [id],
    )
  }
  await migrator.query(
    `INSERT INTO api.workspaces (id, slug, name) VALUES ('${WS}', 'pe-ws', 'PE workspace')`,
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES
      ('${WS}', '${OWNER}', 'owner'),
      ('${WS}', '${AUTHOR}', 'member'),
      ('${WS}', '${OTHER}', 'member')`,
  )
  await migrator.query(
    `INSERT INTO api.projects (id, workspace_id, key, title, display_id, lead_user_id)
     VALUES ('${PROJECT}', '${WS}', 'pe-project', 'PE project', 'PRJ-9501', '${OWNER}')`,
  )

  for (const userId of [AUTHOR, OTHER]) {
    await grantProjectAccess(migrator, {
      workspaceId: WS,
      projectId: PROJECT,
      userId,
    })
  }
  await migrator.query(
    `INSERT INTO api.records (id, workspace_id, project_id, kind, identifier, title, created_by_user_id)
     VALUES ('${RECORD}', '${WS}', '${PROJECT}', 'experiment', 'EXP-B1', 'PE record', '${OWNER}')`,
  )
})

afterAll(async () => {
  for (const client of clients) await client.end()
  await migrator.end()
})

async function comment(userId: string, body: string): Promise<string> {
  const client = await as(userId)

  const made = await client.query<{ id: string }>(
    `SELECT (api.create_record_comment($1, 'record', '{}'::jsonb, $2, '{}'::text[]))->>'id' AS id`,
    [RECORD, body],
  )

  return made.rows[0].id
}

describe('editing and deleting comments', () => {
  it('lets the author change the words and marks the comment edited', async () => {
    const id = await comment(AUTHOR, 'First wording')
    const author = await as(AUTHOR)
    await author.query(`SELECT api.edit_comment($1, 'Better wording')`, [id])

    const row = await migrator.query<{
      body: string
      edited_at: string | null
    }>(`SELECT body, edited_at FROM api.comments WHERE id = $1`, [id])

    expect(row.rows[0].body).toBe('Better wording')
    expect(row.rows[0].edited_at).not.toBeNull()

    const events = await migrator.query(
      `SELECT 1 FROM api.change_events WHERE entity_uuid = $1 AND operation = 'update'`,
      [id],
    )

    expect(events.rowCount).toBe(1)
  })

  it('refuses an edit by anyone but the author, even the owner', async () => {
    const id = await comment(AUTHOR, 'Mine')

    await expectDenied(
      (await as(OTHER)).query(`SELECT api.edit_comment($1, 'Not yours')`, [id]),
      '42501',
    )
    await expectDenied(
      (await as(OWNER)).query(`SELECT api.edit_comment($1, 'Not yours')`, [id]),
      '42501',
    )
  })

  it('keeps a deleted comment in its thread and keeps the replies', async () => {
    const id = await comment(AUTHOR, 'Secret detail')
    const other = await as(OTHER)

    await other.query(
      `SELECT api.reply_to_comment($1, 'A reply', '{}'::text[])`,
      [id],
    )
    await (await as(AUTHOR)).query(`SELECT api.delete_comment($1)`, [id])

    const rows = await migrator.query<{
      body: string
      deleted_at: string | null
      parent_id: string | null
    }>(
      `SELECT body, deleted_at, parent_id FROM api.comments WHERE root_id = $1 ORDER BY created_at`,
      [id],
    )

    expect(rows.rows).toHaveLength(2)
    expect(rows.rows[0].body).toBe('This comment was deleted.')
    expect(rows.rows[0].deleted_at).not.toBeNull()
    expect(rows.rows[1].body).toBe('A reply')

    await expectDenied(
      (await as(AUTHOR)).query(`SELECT api.edit_comment($1, 'Back again')`, [
        id,
      ]),
      'SB003',
    )
  })

  it('lets only the author or a workspace administrator delete', async () => {
    const id = await comment(AUTHOR, 'Moderate me')

    await expectDenied(
      (await as(OTHER)).query(`SELECT api.delete_comment($1)`, [id]),
      '42501',
    )
    await (await as(OWNER)).query(`SELECT api.delete_comment($1)`, [id])

    const row = await migrator.query<{ deleted_by_user_id: string }>(
      `SELECT deleted_by_user_id FROM api.comments WHERE id = $1`,
      [id],
    )

    expect(row.rows[0].deleted_by_user_id).toBe(OWNER)
  })
})

describe('renaming a group', () => {
  it('renames for someone with members access and keeps the members', async () => {
    const owner = await as(OWNER)

    const made = await owner.query<{ id: string }>(
      `SELECT (api.create_workspace_group('Cell culture')).id AS id`,
    )

    const id = made.rows[0].id
    await owner.query(`SELECT api.set_workspace_group_member($1, $2, true)`, [
      id,
      AUTHOR,
    ])
    await owner.query(
      `SELECT api.rename_workspace_group($1, '  Tissue culture ')`,
      [id],
    )

    const group = await migrator.query<{ name: string }>(
      `SELECT name FROM api.workspace_groups WHERE id = $1`,
      [id],
    )

    const members = await migrator.query(
      `SELECT 1 FROM api.workspace_group_memberships WHERE group_id = $1`,
      [id],
    )

    expect(group.rows[0].name).toBe('Tissue culture')
    expect(members.rowCount).toBe(1)

    const events = await migrator.query(
      `SELECT 1 FROM api.change_events WHERE entity_uuid = $1 AND entity_type = 'workspace_group' AND operation = 'update'`,
      [id],
    )

    expect(events.rowCount).toBe(1)
  })

  it('refuses a rename by an ordinary member or to an empty name', async () => {
    const owner = await as(OWNER)

    const made = await owner.query<{ id: string }>(
      `SELECT (api.create_workspace_group('Imaging')).id AS id`,
    )

    const id = made.rows[0].id

    await expectDenied(
      (await as(OTHER)).query(
        `SELECT api.rename_workspace_group($1, 'Hijack')`,
        [id],
      ),
      '42501',
    )
    await expectDenied(
      owner.query(`SELECT api.rename_workspace_group($1, '   ')`, [id]),
      '22023',
    )
  })
})
