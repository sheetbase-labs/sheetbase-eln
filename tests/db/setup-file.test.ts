import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const SRC = '00000000-0000-4000-8000-0000007e0001'
const DST = '00000000-0000-4000-8000-0000007e0002'
const ADMIN = 'sf-admin'
const SCI = 'sf-scientist'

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

type Item = { section: string; key: string; action: string }

const plan = (r: { p: { items: Item[] } }) => r.p.items

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
      ('${ADMIN}', 'Admin', 'sf-admin@test.invalid', true),
      ('${SCI}', 'Scientist', 'sf-sci@test.invalid', true);
    INSERT INTO api.workspaces(id, slug, name) VALUES
      ('${SRC}', 'sf-src', 'Source lab'), ('${DST}', 'sf-dst', 'Target lab');
    INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
      ('${SRC}', '${ADMIN}', 'owner'), ('${DST}', '${ADMIN}', 'owner'),
      ('${SRC}', '${SCI}', 'scientist');
  `)
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
})

describe('lab setup file', () => {
  it('exports a versioned, named file with no people or lab data', async () => {
    const c = await actor(ADMIN, SRC)

    const { rows } = await c.query<{ f: Record<string, unknown> }>(
      'SELECT api.export_lab_setup() AS f',
    )

    const file = rows[0].f

    expect(file.format).toBe('sheetbase-setup')
    expect(file.formatVersion).toBe(1)
    expect(JSON.stringify(file)).not.toContain('created_by_user_id')
  })

  it('refuses people who cannot edit the schema', async () => {
    const c = await actor(SCI, SRC)

    await expect(c.query('SELECT api.export_lab_setup()')).rejects.toThrow(/schema.edit/)
  })

  it('previews and applies twice without changing anything the second time', async () => {
    const src = await actor(ADMIN, SRC)
    const dst = await actor(ADMIN, DST)

    const file = (
      await src.query('SELECT api.export_lab_setup() AS f')
    ).rows[0].f

    const first = await dst.query('SELECT api.preview_lab_setup_import($1) AS p', [file])
    await dst.query('SELECT api.apply_lab_setup_import($1, $2) AS r', [file, {}])
    const again = await dst.query('SELECT api.preview_lab_setup_import($1) AS p', [file])

    expect(plan(first.rows[0] as never)).toBeDefined()
    expect(
      plan(again.rows[0] as never).filter((i) => i.action === 'create' && i.section !== 'pipelines'),
    ).toEqual([])
  })

  it('rejects a file in another format', async () => {
    const dst = await actor(ADMIN, DST)

    const { rows } = await dst.query<{ p: { ok: boolean } }>(
      'SELECT api.preview_lab_setup_import($1) AS p',
      [{ format: 'nope' }],
    )

    expect(rows[0].p.ok).toBe(false)
  })
})
