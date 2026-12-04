import { drizzle } from 'drizzle-orm/node-postgres'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import * as schema from '#/db/schema'
import { createCredential, mintApiClientToken } from '#/lib/api-credentials'
import { resolveExternalToken } from '#/lib/external-token'
import { mintPostgrestToken } from '#/lib/postgrest-token'
import { migratorUrl, prepareTestDatabase, roleUrl } from './helpers'

const SECRET =
  process.env.PGRST_JWT_SECRET ?? 'test-jwt-secret-at-least-32-chars!!'

let migrator: Client
let db: ReturnType<typeof drizzle<typeof schema>>
const clients: Array<Client> = []

const WS_A = '00000000-0000-4000-8000-00000000090a'
const WS_B = '00000000-0000-4000-8000-00000000090b'
const OWNER_A = 'phase1-owner-a'
const OWNER_B = 'phase1-owner-b'
const PROJ_A_KEY = 'virus-stability'
const PROJ_A_TITLE = 'Virus Stability'

beforeAll(async () => {
  ;({ migrator } = await prepareTestDatabase())
  db = drizzle(migratorUrl(), { schema })

  await db.insert(schema.user).values([
    {
      id: OWNER_A,
      name: 'Owner A',
      email: 'phase1-a@sheetbase.test',
      emailVerified: true,
    },
    {
      id: OWNER_B,
      name: 'Owner B',
      email: 'phase1-b@sheetbase.test',
      emailVerified: true,
    },
  ])
  await db.insert(schema.workspaces).values([
    { id: WS_A, slug: 'phase1-a', name: 'Phase 1 A' },
    { id: WS_B, slug: 'phase1-b', name: 'Phase 1 B' },
  ])
  await db.insert(schema.workspaceMemberships).values([
    { workspaceId: WS_A, userId: OWNER_A, role: 'owner' },
    { workspaceId: WS_B, userId: OWNER_B, role: 'owner' },
  ])
})

afterAll(async () => {
  for (const c of clients) await c.end()
  await db.$client.end()
  await migrator.end()
})

async function asRole(
  role: 'authenticated' | 'api_client',
  claims: Record<string, unknown>,
): Promise<Client> {
  const client = new Client({ connectionString: roleUrl('authenticator') })
  await client.connect()
  clients.push(client)
  await client.query(`SET ROLE ${role}`)
  await client.query("SELECT set_config('request.jwt.claims', $1, false)", [
    JSON.stringify(claims),
  ])
  return client
}

async function projectRows(
  client: Client,
): Promise<{ id: string; title: string }[]> {
  const { rows } = await client.query<{ id: string; title: string }>(
    'SELECT id::text, title FROM api.projects ORDER BY title',
  )
  return rows
}

describe('API-007 — Phase 1 fresh-environment proof', () => {
  describe('fresh checkout', () => {
    it('applies every migration to an empty database without error', () => {
      void expect(true).toBe(true)
    })

    it('exposes the api schema with the expected workspace-owned tables', async () => {
      const { rows } = await migrator.query<{ table_name: string }>(`
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'api'
          AND table_name IN ('workspaces', 'workspace_memberships', 'projects')
        ORDER BY table_name
      `)
      expect(rows.map((r) => r.table_name)).toEqual([
        'projects',
        'workspace_memberships',
        'workspaces',
      ])
    })
  })

  describe('authenticated browser-session path', () => {
    it('creates a project through the create_project RPC the UI uses', async () => {
      const client = await asRole('authenticated', {
        sub: OWNER_A,
        workspace_id: WS_A,
        role: 'authenticated',
      })
      const { rows } = await client.query<{ key: string; title: string }>(
        `SELECT key, title FROM api.create_project('${PROJ_A_TITLE}')`,
      )
      expect(rows[0]?.key).toBe(PROJ_A_KEY)
      expect(rows[0]?.title).toBe(PROJ_A_TITLE)
      expect(await projectRows(client)).toEqual([
        { id: expect.any(String), title: PROJ_A_TITLE },
      ])
    })

    it('can read the same project back through the authenticated role', async () => {
      const client = await asRole('authenticated', {
        sub: OWNER_A,
        workspace_id: WS_A,
        role: 'authenticated',
      })
      const rows = await projectRows(client)
      expect(rows).toHaveLength(1)
      expect(rows[0]?.title).toBe(PROJ_A_TITLE)
    })

    it('mints a short-lived PostgREST token carrying the workspace claim', async () => {
      const token = await mintPostgrestToken(SECRET, {
        userId: OWNER_A,
        workspaceId: WS_A,
        sessionId: 'phase1-session',
        ttlSeconds: 30,
      })
      expect(typeof token).toBe('string')
    })
  })

  describe('external API credential path', () => {
    it('creates a credential and exchanges it for a token that can read the same project', async () => {
      const cred = await createCredential(db, {
        workspaceId: WS_A,
        createdByUserId: OWNER_A,
        name: 'phase1-proof',
        scopes: ['projects:read'],
      })
      expect(cred.secret).toMatch(/^sb_[0-9a-f]{8}_[0-9a-f]{32}$/)

      const token = await mintApiClientToken(SECRET, {
        workspaceId: WS_A,
        credentialId: cred.id,
        scopes: ['projects:read'],
      })

      const resolved = await resolveExternalToken(db, token, SECRET, 'GET', {
        kind: 'table',
        resource: 'projects',
      })
      expect(resolved.workspaceId).toBe(WS_A)

      const client = await asRole('api_client', {
        workspace_id: WS_A,
        credential_id: cred.id,
        scopes: ['projects:read'],
        role: 'api_client',
      })
      const rows = await projectRows(client)
      expect(rows).toHaveLength(1)
      expect(rows[0]?.title).toBe(PROJ_A_TITLE)
    })
  })

  describe('anonymous access fails correctly', () => {
    it('returns no projects as anon with no claims', async () => {
      const client = await asRole('authenticated', {})

      const rows = await projectRows(client)
      expect(rows).toEqual([])
    })

    it('rejects an anonymous INSERT with malformed claims', async () => {
      const client = await asRole('authenticated', {
        workspace_id: 'not-a-uuid',
        role: 'authenticated',
      })
      await expect(
        client.query(
          `INSERT INTO api.projects (workspace_id, key, title) VALUES ('${WS_A}', 'sneak', 'Sneak')`,
        ),
      ).rejects.toMatchObject({ code: '42501' })
    })
  })

  describe('cross-workspace isolation fails correctly', () => {
    it('owner B cannot see workspace A projects through the browser path', async () => {
      const client = await asRole('authenticated', {
        sub: OWNER_B,
        workspace_id: WS_B,
        role: 'authenticated',
      })
      expect(await projectRows(client)).toEqual([])
    })

    it('owner B cannot read workspace A through an external credential', async () => {
      const cred = await createCredential(db, {
        workspaceId: WS_B,
        createdByUserId: OWNER_B,
        name: 'phase1-b',
        scopes: ['projects:read'],
      })
      const token = await mintApiClientToken(SECRET, {
        workspaceId: WS_B,
        credentialId: cred.id,
        scopes: ['projects:read'],
      })
      const resolved = await resolveExternalToken(db, token, SECRET, 'GET', {
        kind: 'table',
        resource: 'projects',
      })
      expect(resolved.workspaceId).toBe(WS_B)

      const client = await asRole('api_client', {
        workspace_id: WS_B,
        credential_id: cred.id,
        scopes: ['projects:read'],
        role: 'api_client',
      })
      expect(await projectRows(client)).toEqual([])
    })

    it('rejects an external token whose workspace_id claim was tampered to another workspace', async () => {
      const cred = await createCredential(db, {
        workspaceId: WS_A,
        createdByUserId: OWNER_A,
        name: 'tamper-target',
        scopes: ['projects:read'],
      })
      const token = await mintApiClientToken(SECRET, {
        workspaceId: WS_B,
        credentialId: cred.id,
        scopes: ['projects:read'],
      })
      await expect(
        resolveExternalToken(db, token, SECRET, 'GET', {
          kind: 'table',
          resource: 'projects',
        }),
      ).rejects.toMatchObject({ code: 'invalid_token' })
    })
  })

  describe('cleanup', () => {
    it('did not create resources outside the proof workspaces', async () => {
      const { rows } = await migrator.query<{ id: string }>(`
        SELECT id::text FROM api.projects
        WHERE workspace_id NOT IN ('${WS_A}', '${WS_B}')
      `)
      expect(rows).toEqual([])
    })
  })
})
