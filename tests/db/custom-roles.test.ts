import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { expectDenied, prepareTestDatabase } from './helpers'

const WS = '00000000-0000-4000-8000-00000000b701'
const OWNER = 'cr-owner'
const TECH = 'cr-tech'
const PLAIN = 'cr-plain'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function as(userId: string): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await client.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: userId, workspace_id: WS, role: 'authenticated' }),
  ])

  return client
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())

  for (const id of [OWNER, TECH, PLAIN]) {
    await migrator.query(
      `INSERT INTO internal."user" (id, name, email, "emailVerified")
       VALUES ($1, $1, $1 || '@cr.test', true)`,
      [id],
    )
  }
  await migrator.query(
    `INSERT INTO api.workspaces (id, slug, name) VALUES ('${WS}', 'cr-ws', 'CR workspace')`,
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES
      ('${WS}', '${OWNER}', 'owner'),
      ('${WS}', '${TECH}', 'scientist'),
      ('${WS}', '${PLAIN}', 'scientist')`,
  )
})

afterAll(async () => {
  for (const client of clients) await client.end()
  await migrator.end()
})

async function level(userId: string, area: string): Promise<string> {
  const client = await as(userId)

  const row = await client.query<{ level: string }>(
    `SELECT api.settings_access_level($1, $2) AS level`,
    [WS, area],
  )

  return row.rows[0].level
}

async function canDo(userId: string, capability: string): Promise<boolean> {
  const client = await as(userId)

  const row = await client.query<{ ok: boolean }>(
    `SELECT api.has_capability($1, $2) AS ok`,
    [WS, capability],
  )

  return row.rows[0].ok
}

async function makeRole(name: string, base = 'scientist'): Promise<string> {
  const owner = await as(OWNER)

  const made = await owner.query<{ id: string }>(
    `SELECT id FROM api.create_custom_role($1, $2, 'Looks after the instruments')`,
    [name, base],
  )

  return made.rows[0].id
}

describe('custom roles', () => {
  it('start from a built-in role and carry their own settings and work choices', async () => {
    const id = await makeRole('Lab technician')
    const owner = await as(OWNER)

    expect(await level(TECH, 'instruments')).toBe('none')
    expect(await canDo(TECH, 'work.comments')).toBe(true)

    await owner.query(`SELECT api.assign_custom_role($1, $2)`, [TECH, id])

    const member = await migrator.query<{
      role: string
      custom_role_id: string
    }>(
      `SELECT role, custom_role_id FROM api.workspace_memberships WHERE user_id = $1`,
      [TECH],
    )

    expect(member.rows[0]).toEqual({ role: 'scientist', custom_role_id: id })

    // Nothing is set for the custom role yet, so the base role's choices apply.
    expect(await level(TECH, 'instruments')).toBe('none')
    expect(await canDo(TECH, 'work.comments')).toBe(true)

    await owner.query(
      `SELECT api.set_settings_access($1, 'instruments', $2, 'manage')`,
      [WS, `custom:${id}`],
    )
    await owner.query(
      `SELECT api.set_settings_access($1, 'work_comments', $2, 'none')`,
      [WS, `custom:${id}`],
    )

    expect(await level(TECH, 'instruments')).toBe('manage')
    expect(await canDo(TECH, 'work.comments')).toBe(false)

    // Someone on the plain built-in role is untouched.
    expect(await level(PLAIN, 'instruments')).toBe('none')
    expect(await canDo(PLAIN, 'work.comments')).toBe(true)

    // Everything else that follows the base role still does.
    expect(await canDo(TECH, 'record.create')).toBe(true)
  })

  it('are dropped when the built-in role is changed', async () => {
    const id = await makeRole('Short lived')
    const owner = await as(OWNER)
    await owner.query(`SELECT api.assign_custom_role($1, $2)`, [PLAIN, id])
    await owner.query(`SELECT api.change_member_role($1, $2, 'scientist')`, [
      WS,
      PLAIN,
    ])

    const row = await migrator.query<{ custom_role_id: string | null }>(
      `SELECT custom_role_id FROM api.workspace_memberships WHERE user_id = $1`,
      [PLAIN],
    )

    expect(row.rows[0].custom_role_id).toBeNull()

    await owner.query(`SELECT api.assign_custom_role($1, $2)`, [PLAIN, id])
    await migrator.query(
      `UPDATE api.workspace_memberships SET role = 'analyst' WHERE user_id = $1`,
      [PLAIN],
    )

    const synced = await migrator.query<{ custom_role_id: string | null }>(
      `SELECT custom_role_id FROM api.workspace_memberships WHERE user_id = $1`,
      [PLAIN],
    )

    expect(synced.rows[0].custom_role_id).toBeNull()
    await migrator.query(
      `UPDATE api.workspace_memberships SET role = 'scientist' WHERE user_id = $1`,
      [PLAIN],
    )
  })

  it('are renamed and deleted, but not while someone holds them', async () => {
    const id = await makeRole('Temporary')
    const owner = await as(OWNER)

    await owner.query(
      `SELECT api.update_custom_role($1, 'Temp role', 'Changed')`,
      [id],
    )

    const renamed = await migrator.query<{ name: string; description: string }>(
      `SELECT name, description FROM api.custom_roles WHERE id = $1`,
      [id],
    )

    expect(renamed.rows[0]).toEqual({
      name: 'Temp role',
      description: 'Changed',
    })

    await owner.query(`SELECT api.assign_custom_role($1, $2)`, [PLAIN, id])
    await owner.query(
      `SELECT api.set_settings_access($1, 'audit', $2, 'view')`,
      [WS, `custom:${id}`],
    )

    await expect(
      owner.query(`SELECT api.delete_custom_role($1)`, [id]),
    ).rejects.toThrow(/still hold this role/)

    await owner.query(`SELECT api.assign_custom_role($1, NULL)`, [PLAIN])
    await owner.query(`SELECT api.delete_custom_role($1)`, [id])

    const left = await migrator.query(
      `SELECT 1 FROM api.custom_roles WHERE id = $1
       UNION ALL SELECT 1 FROM api.settings_access WHERE role = $2`,
      [id, `custom:${id}`],
    )

    expect(left.rowCount).toBe(0)

    const events = await migrator.query(
      `SELECT payload->>'effect' AS effect FROM api.change_events
        WHERE entity_type = 'workspace_settings' AND payload->>'effect' LIKE 'custom_role.%'
          AND payload->>'roleId' = $1`,
      [id],
    )

    expect(events.rows.map((row) => row.effect).sort()).toEqual([
      'custom_role.created',
      'custom_role.deleted',
      'custom_role.updated',
    ])
  })

  it('refuse a built-in name, a repeated name and anyone but the owner', async () => {
    const owner = await as(OWNER)
    await makeRole('Unique name')

    await expect(
      owner.query(`SELECT api.create_custom_role('Steward', 'viewer')`),
    ).rejects.toThrow(/built-in role/)
    await expect(
      owner.query(`SELECT api.create_custom_role('unique NAME', 'viewer')`),
    ).rejects.toThrow(/already exists/)

    const member = await as(PLAIN)

    await expectDenied(
      member.query(`SELECT api.create_custom_role('Sneaky', 'admin')`),
      '42501',
    )
  })
})
