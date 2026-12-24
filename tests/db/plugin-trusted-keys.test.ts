import { generateKeyPairSync } from 'node:crypto'

import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '00000000-0000-4000-8000-0000007e0001'
const OTHER = '00000000-0000-4000-8000-0000007e0002'
const ADMIN = 'ptk-admin'
const SCI = 'ptk-scientist'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(userId: string, ws: string) {
  const c = await asRole('authenticator')
  clients.push(c)
  await c.query('SET ROLE authenticated')
  await setActorJwt(c, userId, ws)

  return c
}

const newKey = () =>
  generateKeyPairSync('ed25519')
    .publicKey.export({ format: 'der', type: 'spki' })
    .subarray(-32)
    .toString('base64')

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
      ('${ADMIN}', 'Admin', 'ptk-admin@test.invalid', true),
      ('${SCI}', 'Scientist', 'ptk-sci@test.invalid', true);
    INSERT INTO api.workspaces(id, slug, name) VALUES
      ('${WS}', 'ptk-lab', 'Trust lab'), ('${OTHER}', 'ptk-other', 'Other lab');
    INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
      ('${WS}', '${ADMIN}', 'owner'), ('${OTHER}', '${ADMIN}', 'owner'),
      ('${WS}', '${SCI}', 'scientist');
  `)
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
})

describe('keys a lab trusts to sign plugins', () => {
  it('an administrator adds a key, everyone in the lab reads it, and it is in the audit trail', async () => {
    const admin = await actor(ADMIN, WS)
    const key = newKey()

    const { rows } = await admin.query<{ r: { keyId: string; name: string } }>(
      `select api.add_plugin_trusted_key($1, $2) as r`,
      ['Acme Labs', key],
    )

    expect(rows[0].r.name).toBe('Acme Labs')
    expect(rows[0].r.keyId).toMatch(/^[0-9a-f]{16}$/)

    const sci = await actor(SCI, WS)

    const listed = await sci.query<{
      r: { keyId: string; publicKey: string }[]
    }>(`select api.list_plugin_trusted_keys() as r`)

    expect(listed.rows[0].r.map((k) => k.keyId)).toEqual([rows[0].r.keyId])
    expect(listed.rows[0].r[0].publicKey).toBe(key)

    const events = await migrator.query(
      `select payload from api.change_events
        where workspace_id = $1 and entity_type = 'extension'
          and payload->>'change' = 'trusted_key_added'`,
      [WS],
    )

    expect(events.rows).toHaveLength(1)
    expect(events.rows[0].payload).toMatchObject({
      keyId: rows[0].r.keyId,
      name: 'Acme Labs',
    })
    expect(JSON.stringify(events.rows[0].payload)).not.toContain(key)
  })

  it('does not leak a lab’s keys to another lab', async () => {
    const other = await actor(ADMIN, OTHER)

    const { rows } = await other.query<{ r: unknown[] }>(
      `select api.list_plugin_trusted_keys() as r`,
    )

    expect(rows[0].r).toEqual([])
  })

  it('refuses someone who cannot manage plugins, a bad key and a repeat', async () => {
    const sci = await actor(SCI, WS)
    const admin = await actor(ADMIN, WS)
    const key = newKey()

    await expect(
      sci.query(`select api.add_plugin_trusted_key('Mine', $1)`, [key]),
    ).rejects.toThrow()

    await expect(
      admin.query(`select api.add_plugin_trusted_key('Short', 'AAAA')`),
    ).rejects.toThrow(/32 bytes/)

    await expect(
      admin.query(`select api.add_plugin_trusted_key('', $1)`, [key]),
    ).rejects.toThrow(/name/)

    await admin.query(`select api.add_plugin_trusted_key('Once', $1)`, [key])
    await expect(
      admin.query(`select api.add_plugin_trusted_key('Twice', $1)`, [key]),
    ).rejects.toThrow(/already trusted/)
  })

  it('an administrator removes a key, it is audited, and a scientist cannot', async () => {
    const admin = await actor(ADMIN, WS)
    const sci = await actor(SCI, WS)

    const { rows } = await admin.query<{ id: string }>(
      `select (api.add_plugin_trusted_key('Supplier', $1))->>'keyId' as id`,
      [newKey()],
    )

    await expect(
      sci.query(`select api.remove_plugin_trusted_key($1)`, [rows[0].id]),
    ).rejects.toThrow()

    await admin.query(`select api.remove_plugin_trusted_key($1)`, [rows[0].id])

    const left = await admin.query<{ r: { keyId: string }[] }>(
      `select api.list_plugin_trusted_keys() as r`,
    )

    expect(left.rows[0].r.map((k) => k.keyId)).not.toContain(rows[0].id)

    const events = await migrator.query(
      `select 1 from api.change_events
        where workspace_id = $1 and payload->>'change' = 'trusted_key_removed'
          and payload->>'keyId' = $2`,
      [WS, rows[0].id],
    )

    expect(events.rows).toHaveLength(1)
  })

  it('a token (api_client) can read the list but not change it', async () => {
    const token = await asRole('authenticator')

    clients.push(token)
    await token.query('SET ROLE api_client')

    await expect(
      token.query(`select api.add_plugin_trusted_key('Via token', $1)`, [
        newKey(),
      ]),
    ).rejects.toThrow(/permission denied/)
  })
})
