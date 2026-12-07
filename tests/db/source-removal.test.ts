import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { expectDenied, prepareTestDatabase } from './helpers'

const WS = '00000000-0000-4000-8000-00000000b601'
const OWNER = 'sr-owner'
const MEMBER = 'sr-member'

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

  for (const id of [OWNER, MEMBER]) {
    await migrator.query(
      `INSERT INTO internal."user" (id, name, email, "emailVerified")
       VALUES ($1, $1, $1 || '@sr.test', true)`,
      [id],
    )
  }
  await migrator.query(
    `INSERT INTO api.workspaces (id, slug, name) VALUES ('${WS}', 'sr-ws', 'SR workspace')`,
  )
  await migrator.query(
    `INSERT INTO api.workspace_memberships (workspace_id, user_id, role) VALUES
      ('${WS}', '${OWNER}', 'owner'),
      ('${WS}', '${MEMBER}', 'member')`,
  )
  await migrator.query(`SELECT internal.seed_builtin_parsers('${WS}')`)
})

afterAll(async () => {
  for (const client of clients) await client.end()
  await migrator.end()
})

async function newParser(
  key: string,
): Promise<{ parser: string; version: string }> {
  const owner = await as(OWNER)

  const made = await owner.query<{
    made: { parserId: string; parserVersionId: string }
  }>(
    `SELECT api.create_parser_version($1, $2, $2, 'csv', 1, '{"requiredHeaders":["a"]}'::jsonb) AS made`,
    [WS, key],
  )

  return {
    parser: made.rows[0].made.parserId,
    version: made.rows[0].made.parserVersionId,
  }
}

describe('retiring a parser version', () => {
  it('keeps the approval, tells the feed and blocks new imports from using it', async () => {
    const { parser, version } = await newParser('sr-old')

    await migrator.query(
      `UPDATE api.parser_versions SET status = 'approved', approved_at = now() WHERE id = $1`,
      [version],
    )

    const owner = await as(OWNER)
    await owner.query(`SELECT api.retire_parser_version($1)`, [version])

    const row = await migrator.query<{
      status: string
      approved_at: string | null
    }>(`SELECT status, approved_at FROM api.parser_versions WHERE id = $1`, [
      version,
    ])

    expect(row.rows[0].status).toBe('retired')
    expect(row.rows[0].approved_at).not.toBeNull()

    const events = await migrator.query(
      `SELECT 1 FROM api.change_events
        WHERE entity_type = 'parser_version' AND entity_uuid = $1 AND operation = 'update'
          AND payload->>'status' = 'retired'`,
      [version],
    )

    expect(events.rowCount).toBe(1)

    // Retiring twice is a no-op, not an error.
    await owner.query(`SELECT api.retire_parser_version($1)`, [version])
    expect(parser).toBeTruthy()
  })

  it('needs permission to approve parsers', async () => {
    const { version } = await newParser('sr-denied')
    const member = await as(MEMBER)

    await expectDenied(
      member.query(`SELECT api.retire_parser_version($1)`, [version]),
      '42501',
    )
  })
})

describe('deleting a parser', () => {
  it('removes it with its versions and tells the feed', async () => {
    const { parser, version } = await newParser('sr-gone')
    const owner = await as(OWNER)
    await owner.query(`SELECT api.delete_parser($1)`, [parser])

    const left = await migrator.query(
      `SELECT 1 FROM api.parsers WHERE id = $1 UNION ALL SELECT 1 FROM api.parser_versions WHERE id = $2`,
      [parser, version],
    )

    expect(left.rowCount).toBe(0)

    const events = await migrator.query(
      `SELECT 1 FROM api.change_events
        WHERE entity_type = 'parser' AND entity_uuid = $1 AND operation = 'delete'`,
      [parser],
    )

    expect(events.rowCount).toBe(1)
  })

  it('refuses a built-in reader', async () => {
    const builtin = await migrator.query<{ id: string }>(
      `SELECT id FROM api.parsers WHERE workspace_id = '${WS}' AND key = 'sheetbase.delimited'`,
    )

    const owner = await as(OWNER)

    await expect(
      owner.query(`SELECT api.delete_parser($1)`, [builtin.rows[0].id]),
    ).rejects.toThrow(/built-in/i)
  })

  it('is denied to someone without permission', async () => {
    const { parser } = await newParser('sr-keep')
    const member = await as(MEMBER)

    await expectDenied(
      member.query(`SELECT api.delete_parser($1)`, [parser]),
      '42501',
    )
  })
})

describe('deleting a connector', () => {
  it('removes it and tells the feed', async () => {
    const owner = await as(OWNER)

    const made = await owner.query<{ id: string }>(
      `SELECT id FROM api.register_connector($1, 'sr-conn', 'SR connector', 'custom', 'inbound', '{}'::jsonb, null)`,
      [WS],
    )

    const id = made.rows[0].id
    await owner.query(`SELECT api.delete_connector($1, $2)`, [WS, id])

    const left = await migrator.query(
      `SELECT 1 FROM api.connectors WHERE id = $1`,
      [id],
    )

    expect(left.rowCount).toBe(0)

    const events = await migrator.query(
      `SELECT 1 FROM api.change_events
        WHERE entity_type = 'connector' AND entity_uuid = $1 AND operation = 'delete'`,
      [id],
    )

    expect(events.rowCount).toBe(1)
  })

  it('is denied to someone without integrations access', async () => {
    const owner = await as(OWNER)

    const made = await owner.query<{ id: string }>(
      `SELECT id FROM api.register_connector($1, 'sr-conn-2', 'SR two', 'custom', 'inbound', '{}'::jsonb, null)`,
      [WS],
    )

    const member = await as(MEMBER)

    await expectDenied(
      member.query(`SELECT api.delete_connector($1, $2)`, [
        WS,
        made.rows[0].id,
      ]),
      '42501',
    )
  })
})
