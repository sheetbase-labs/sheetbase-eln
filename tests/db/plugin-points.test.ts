import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { validateExtensionManifest } from '#/lib/extensions/manifest'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildPluginPackage, toStored } from '#/lib/extensions/package'
import { prepareTestDatabase } from './helpers'

const WS = '0e050000-0000-4000-8000-0000000000e1'
const OWNER = 'ext5-owner'
const ADMIN = 'ext5-admin'
const STEWARD = 'ext5-steward'
const MEMBER = 'ext5-member'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(userId: string): Promise<Client> {
  const client = await asRole('authenticator')
  clients.push(client)
  await client.query('SET ROLE authenticated')
  await client.query(`select set_config('request.jwt.claims',$1,false)`, [
    JSON.stringify({ role: 'authenticated', sub: userId, workspace_id: WS }),
  ])
  return client
}

const EXAMPLE = join(process.cwd(), 'sdks/plugin-python/examples/cell-count')

function exampleFiles(dir = '', out: Record<string, string> = {}) {
  for (const entry of readdirSync(join(EXAMPLE, dir), {
    withFileTypes: true,
  })) {
    const path = dir ? `${dir}/${entry.name}` : entry.name
    if (entry.isDirectory()) exampleFiles(path, out)
    else if (/^(plugin\.json|README\.md|LICENSE.*|python\/.*\.py)$/.test(path))
      out[path] = readFileSync(join(EXAMPLE, path), 'utf8')
  }
  return out
}

const sample = () =>
  structuredClone(buildPluginPackage(exampleFiles()).manifest) as any

async function install(client: Client, key: string, manifest: unknown) {
  return (
    await client.query(
      `select * from api.install_extension($1,$2,$3,$4,$5,$6::jsonb,true)`,
      [
        WS,
        key,
        (manifest as { name: string }).name,
        (manifest as { version: string }).version,
        (manifest as { source: string }).source,
        JSON.stringify(manifest),
      ],
    )
  ).rows[0] as { id: string; status: string }
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  await migrator.query(
    `insert into api.workspaces(id,slug,name,status) values ('${WS}','ext5','EXT5','active') on conflict (id) do nothing`,
  )
  for (const [id, role] of [
    [OWNER, 'owner'],
    [ADMIN, 'admin'],
    [STEWARD, 'steward'],
    [MEMBER, 'member'],
  ] as const) {
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values($1,$1,$2,'f') on conflict (id) do nothing`,
      [id, `${id}@test`],
    )
    await migrator.query(
      `insert into api.workspace_memberships(workspace_id,user_id,role) values($1,$2,$3) on conflict do nothing`,
      [WS, id, role],
    )
  }
})

afterAll(async () => {
  for (const c of clients) await c.end().catch(() => {})
  await migrator.end().catch(() => {})
})

describe('runner point manifests in SQL', () => {
  it('installs the sample and agrees with the TypeScript validator', async () => {
    expect(validateExtensionManifest(sample())).toEqual([])
    const owner = await actor(OWNER)
    const row = await install(owner, 'cell-count', sample())
    expect(row.status).toBe('installed')
  })

  it('rejects the same bad declarations TypeScript rejects', async () => {
    const owner = await actor(OWNER)
    const op = (m: any) => m.contributions.operations[0]
    const bad: Array<[string, (m: any) => void]> = [
      ['bad id', (m) => (op(m).id = 'Bad Id')],
      ['bad runner', (m) => (op(m).runner = { kind: 'shell', code: 'ls' })],
      ['bad field type', (m) => (op(m).outputs[0].type = 'blob')],
      ['bad access', (m) => (op(m).access = 'sign')],
      ['no description', (m) => delete op(m).description],
    ]
    let n = 0
    for (const [label, mutate] of bad) {
      const m = sample()
      mutate(m)
      expect(
        validateExtensionManifest(m).length,
        `ts: ${label}`,
      ).toBeGreaterThan(0)
      await expect(
        install(owner, `bad-${n++}`, m),
        `sql: ${label}`,
      ).rejects.toMatchObject({ code: 'SB034' })
    }
  })
})

describe('the data and search points in SQL', () => {
  const cases = JSON.parse(
    readFileSync(
      join(process.cwd(), 'sdks/plugin-python/tests/point_cases.json'),
      'utf8',
    ),
  ) as Array<{
    name: string
    valid: boolean
    manifest: { provides: Record<string, unknown> }
  }>

  const packageOnly = new Set([
    'connectors: a parse function that does not exist',
    'barcode-formats: parse points at nothing',
    'record-actions: missing function',
  ])
  const stored = (provides: Record<string, unknown>) => ({
    id: 'acme.demo',
    name: 'Demo',
    version: '1.0.0',
    source: 'package:acme.demo',
    capabilities: [],
    scopes: ['projects:read'],
    contributions: Object.fromEntries(
      Object.entries(provides).map(([point, entries]) => [
        point,
        // A note has no code to run, so it keeps no runner.
        point === 'assistant-knowledge' ? entries : toStored(entries),
      ]),
    ),
  })

  it.each(cases.filter((c) => !packageOnly.has(c.name)))(
    '$name',
    async ({ valid, manifest }) => {
      const result = migrator.query(
        'select internal.validate_extension_manifest($1::jsonb)',
        [JSON.stringify(stored(manifest.provides))],
      )
      if (valid) await expect(result).resolves.toBeDefined()
      else await expect(result).rejects.toMatchObject({ code: 'SB034' })
    },
  )

  it('saves a label template that names a plugin layout and code, and refuses a made-up name', async () => {
    const owner = await actor(OWNER)
    const save = (name: string, barcode: string, layout: string) =>
      owner.query(
        `select * from api.save_label_template($1, null, $2, 'sample', 50, 25, $3, true, false, true, true, false, $4)`,
        [WS, name, barcode, layout],
      )
    const saved = await save(
      'Plugin look',
      'plugin.lab-inventory.code39',
      'plugin.lab-inventory.cryo-compact',
    )
    expect(saved.rows[0]).toMatchObject({
      barcode_type: 'plugin.lab-inventory.code39',
      layout: 'plugin.lab-inventory.cryo-compact',
    })
    const plain = await owner.query(
      `select * from api.save_label_template($1, null, 'Plain look', 'sample', 50, 25, 'qr', true, false, true, true, false)`,
      [WS],
    )
    expect(plain.rows[0].layout).toBe('standard')
    await expect(save('Bad code', 'made up', 'standard')).rejects.toMatchObject(
      {
        code: '23514',
      },
    )
    await expect(save('Bad layout', 'qr', 'made up')).rejects.toMatchObject({
      code: '23514',
    })
  })
})

describe('a plugin is on or off as a whole', () => {
  it('has no switch for a single part any more', async () => {
    const owner = await actor(OWNER)
    const found = await owner.query(
      `select to_regprocedure('api.set_extension_point_enabled(uuid,uuid,text,boolean)') as fn`,
    )
    expect(found.rows[0].fn).toBeNull()
  })

  it('clears the note on a plugin the app switched off once someone switches it on', async () => {
    const owner = await actor(OWNER)
    const ext = await install(owner, 'was-partly-off', sample())
    await migrator.query(
      `update api.extensions set status = 'disabled', off_reason = 'parts-were-off' where id = $1`,
      [ext.id],
    )
    const on = (
      await owner.query(`select * from api.enable_extension($1,$2)`, [
        WS,
        ext.id,
      ])
    ).rows[0]
    expect(on).toMatchObject({ status: 'enabled', off_reason: null })
  })

  it('refuses a made-up reason', async () => {
    const owner = await actor(OWNER)
    const ext = await install(owner, 'bad-reason', sample())
    await expect(
      migrator.query(
        `update api.extensions set off_reason = 'because' where id = $1`,
        [ext.id],
      ),
    ).rejects.toMatchObject({ code: '23514' })
  })
})
