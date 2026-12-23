import { readFileSync } from 'node:fs'

import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '00000000-0000-4000-8000-0000007f0001'
const OTHER = '00000000-0000-4000-8000-0000007f0002'
const ADMIN = 'ps-admin'
const SCI = 'ps-scientist'

const SETUP_V1 = readFileSync(
  'sdks/plugin-python/examples/cell-count/setup.json',
  'utf8',
)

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

async function installPlugin(
  ws: string,
  key: string,
  version: string,
  files: Record<string, string>,
) {
  const { rows } = await migrator.query<{ id: string }>(
    `INSERT INTO api.extensions(workspace_id, key, name, version, source, manifest, status)
     VALUES ($1, $2, 'Cell count', $3, 'https://example.test/cell-count', '{}'::jsonb, 'installed')
     ON CONFLICT (workspace_id, key) DO UPDATE SET version = excluded.version
     RETURNING id`,
    [ws, key, version],
  )

  await migrator.query(
    `INSERT INTO internal.extension_packages(extension_id, workspace_id, sha256, size, files)
     VALUES ($1, $2, 'x', 1, $3::jsonb)
     ON CONFLICT (extension_id) DO UPDATE SET files = excluded.files`,
    [rows[0].id, ws, JSON.stringify(files)],
  )

  return rows[0].id
}

type Preview = {
  hasSetup: boolean
  state: string
  preview?: {
    ok: boolean
    items: { section: string; key: string; action: string; choices: string[] }[]
  }
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(`
    INSERT INTO internal."user"(id, name, email, "emailVerified") VALUES
      ('${ADMIN}', 'Admin', 'ps-admin@test.invalid', true),
      ('${SCI}', 'Scientist', 'ps-sci@test.invalid', true);
    INSERT INTO api.workspaces(id, slug, name) VALUES
      ('${WS}', 'ps-lab', 'Plugin lab'), ('${OTHER}', 'ps-other', 'Other lab');
    INSERT INTO api.workspace_memberships(workspace_id, user_id, role) VALUES
      ('${WS}', '${ADMIN}', 'owner'), ('${OTHER}', '${ADMIN}', 'owner'),
      ('${WS}', '${SCI}', 'scientist');
  `)
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
})

describe('plugin setup', () => {
  it('lists only plugins that carry a setup, as new until looked at', async () => {
    await installPlugin(WS, 'plain', '1.0.0', { 'plugin.json': '{}' })
    await installPlugin(WS, 'cell-count', '1.0.0', {
      'plugin.json': '{}',
      'setup.json': SETUP_V1,
    })
    const c = await actor(ADMIN, WS)

    const { rows } = await c.query<{
      l: { key: string; hasSetup: boolean; state: string; items: number }[]
    }>('SELECT api.list_plugin_setups() AS l')

    expect(rows[0].l).toMatchObject([
      { key: 'cell-count', hasSetup: true, state: 'new', items: 2 },
    ])
    expect(JSON.stringify(rows[0].l)).not.toContain('document')
  })

  it('previews against the lab without changing it', async () => {
    const c = await actor(ADMIN, WS)

    const id = (
      await migrator.query<{ id: string }>(
        `SELECT id FROM api.extensions WHERE key = 'cell-count' AND workspace_id = $1`,
        [WS],
      )
    ).rows[0].id

    const { rows } = await c.query<{ p: Preview }>(
      'SELECT api.preview_plugin_setup($1) AS p',
      [id],
    )

    expect(rows[0].p.preview?.ok).toBe(true)
    expect(
      rows[0].p.preview?.items.map((i) => `${i.section}/${i.key}`),
    ).toEqual(['termLists/culture_media', 'recordTypes/cell_culture_flask'])
    expect(rows[0].p.preview?.items.every((i) => i.action === 'create')).toBe(
      true,
    )

    const { rows: made } = await migrator.query(
      `SELECT 1 FROM api.term_lists WHERE workspace_id = $1 AND key = 'culture_media'`,
      [WS],
    )

    expect(made).toEqual([])
  })

  it('refuses people who cannot manage plugins', async () => {
    const c = await actor(SCI, WS)

    await expect(c.query('SELECT api.list_plugin_setups()')).rejects.toThrow(
      /extensions.manage/,
    )
  })

  it('does not read another workspace’s plugin', async () => {
    const c = await actor(ADMIN, OTHER)

    const id = (
      await migrator.query<{ id: string }>(
        `SELECT id FROM api.extensions WHERE key = 'cell-count' AND workspace_id = $1`,
        [WS],
      )
    ).rows[0].id

    await expect(
      c.query('SELECT api.preview_plugin_setup($1)', [id]),
    ).rejects.toThrow(/not found/)
  })

  it('applies what is new, marks it reviewed and sends the event', async () => {
    const c = await actor(ADMIN, WS)

    const id = (
      await migrator.query<{ id: string }>(
        `SELECT id FROM api.extensions WHERE key = 'cell-count' AND workspace_id = $1`,
        [WS],
      )
    ).rows[0].id

    const { rows } = await c.query<{
      r: { counts: Record<string, number> }
    }>('SELECT api.apply_plugin_setup($1, $2) AS r', [id, {}])

    expect(rows[0].r.counts.created).toBe(2)
    expect(rows[0].r.counts.failed).toBe(0)

    const terms = await migrator.query(
      `SELECT t.key FROM api.term_list_terms t JOIN api.term_lists l ON l.id = t.term_list_id
        WHERE l.workspace_id = $1 AND l.key = 'culture_media' ORDER BY t.key`,
      [WS],
    )

    expect(terms.rows.map((r) => r.key)).toEqual(['dmem', 'emem', 'rpmi_1640'])

    const state = await c.query<{
      l: { state: string; appliedVersion: string }[]
    }>('SELECT api.list_plugin_setups() AS l')

    expect(state.rows[0].l[0]).toMatchObject({
      state: 'reviewed',
      appliedVersion: '1.0.0',
    })

    const events = await migrator.query(
      `SELECT payload FROM api.change_events
        WHERE workspace_id = $1 AND entity_type = 'extension' AND payload->>'change' = 'setup_applied'`,
      [WS],
    )

    expect(events.rows).toHaveLength(1)
    expect(events.rows[0].payload).toMatchObject({
      extensionKey: 'cell-count',
      version: '1.0.0',
    })
  })

  it('shows an update as changed and never overwrites the lab’s own edits', async () => {
    const c = await actor(ADMIN, WS)
    const v2 = JSON.parse(SETUP_V1)

    v2.contents.termLists[0].terms.push({ key: 'dmem_f12', label: 'DMEM/F-12' })
    // The lab renamed a term itself.
    await migrator.query(
      `UPDATE api.term_list_terms t SET label = 'Our DMEM'
         FROM api.term_lists l WHERE l.id = t.term_list_id AND l.workspace_id = $1 AND t.key = 'dmem'`,
      [WS],
    )

    const id = await installPlugin(WS, 'cell-count', '1.1.0', {
      'plugin.json': '{}',
      'setup.json': JSON.stringify(v2),
    })

    const { rows } = await c.query<{ p: Preview }>(
      'SELECT api.preview_plugin_setup($1) AS p',
      [id],
    )

    expect(rows[0].p.state).toBe('changed')
    expect(rows[0].p.preview?.items).toMatchObject([
      { key: 'culture_media', action: 'conflict', choices: ['add', 'skip'] },
      {
        key: 'cell_culture_flask',
        action: expect.stringMatching(/same|pending/),
      },
    ])

    await c.query('SELECT api.apply_plugin_setup($1, $2)', [
      id,
      { 'termLists/culture_media': 'add' },
    ])

    const terms = await migrator.query(
      `SELECT t.key, t.label FROM api.term_list_terms t JOIN api.term_lists l ON l.id = t.term_list_id
        WHERE l.workspace_id = $1 AND l.key = 'culture_media' ORDER BY t.key`,
      [WS],
    )

    expect(terms.rows).toEqual([
      { key: 'dmem', label: 'Our DMEM' },
      { key: 'dmem_f12', label: 'DMEM/F-12' },
      { key: 'emem', label: 'EMEM' },
      { key: 'rpmi_1640', label: 'RPMI 1640' },
    ])
  })

  it('leaves what the setup added when the plugin is removed', async () => {
    const c = await actor(ADMIN, WS)

    const id = (
      await migrator.query<{ id: string }>(
        `SELECT id FROM api.extensions WHERE key = 'cell-count' AND workspace_id = $1`,
        [WS],
      )
    ).rows[0].id

    await c.query('SELECT api.remove_extension($1, $2)', [WS, id])

    const kept = await migrator.query(
      `SELECT 1 FROM api.term_lists WHERE workspace_id = $1 AND key = 'culture_media'`,
      [WS],
    )

    expect(kept.rows).toHaveLength(1)

    const state = await migrator.query(
      `SELECT 1 FROM internal.extension_setup_state WHERE workspace_id = $1`,
      [WS],
    )

    expect(state.rows).toEqual([])
  })

  it('says so for a plugin without a setup', async () => {
    const c = await actor(ADMIN, WS)

    const id = await installPlugin(WS, 'plain', '1.0.0', {
      'plugin.json': '{}',
    })

    await expect(
      c.query('SELECT api.apply_plugin_setup($1, $2)', [id, {}]),
    ).rejects.toThrow(/brings no setup/)
  })
})
