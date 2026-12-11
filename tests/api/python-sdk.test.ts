import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

import { config } from 'dotenv'
import { drizzle } from 'drizzle-orm/node-postgres'
import { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import * as schema from '#/db/schema'
import {
  createCredential,
  CredentialError,
  exchangeCredential,
  mintPersonalApiToken,
} from '#/lib/api-credentials'
import { VALID_SCOPES } from '#/lib/api-credential-scopes'
import { resolveExternalToken } from '#/lib/external-token'
import { handleProxyRequest } from '#/lib/postgrest-proxy'
import { grantFixtureProjectAccess } from './project-fixtures'

config({ path: ['.env.local', '.env'] })

// The Python SDK against a real local API: the SDK talks HTTP to a small server
// that runs the same token exchange and the same /api/db proxy as the app, over
// the isolated database and PostgREST this suite starts. The flows themselves
// are in sdks/python/live_tests.

const WS = '7e000000-0000-4000-8000-0000000000a1'
const PROJECT = '7e000000-0000-4000-8000-0000000000a2'
const USER = 'python-sdk-live-owner'
const AUTHOR = 'python-sdk-live-author'
const AUTHOR_SESSION = 'python-sdk-live-author-session'
const SECRET = process.env.PGRST_JWT_SECRET ?? ''

let admin: Client
let credential = ''
let server: ReturnType<typeof createServer>
let baseUrl = ''
let submissions: Array<{ id: string; digest: string }> = []

// Submitting for review needs a signed-in person's session, so the test does
// it as another member straight in the database; the SDK user is the reviewer.
async function submitForReview(title: string): Promise<{
  id: string
  digest: string
}> {
  const author = new Client({ connectionString: process.env.DATABASE_URL })
  await author.connect()

  try {
    await author.query('SET ROLE authenticated')
    await author.query(`SELECT set_config('request.jwt.claims', $1, false)`, [
      JSON.stringify({
        sub: AUTHOR,
        workspace_id: WS,
        session_id: AUTHOR_SESSION,
        role: 'authenticated',
      }),
    ])

    const made = await author.query<{ id: string }>(
      `SELECT (api.create_record($1,'experiment',$2,'draft',ARRAY[]::text[],'{}'::jsonb)).id AS id`,
      [PROJECT, title],
    )

    const preview = await author.query<{ result: { sourceDigest: string } }>(
      'SELECT api.preview_submission_digest($1) AS result',
      [made.rows[0]!.id],
    )

    const digest = preview.rows[0]!.result.sourceDigest

    const submitted = await author.query<{
      result: { submission: { id: string } }
    }>(
      `SELECT api.submit_record_revision($1,$2,'default-scientific-review',1,ARRAY[$3],true,$4) AS result`,
      [made.rows[0]!.id, digest, USER, `sdk-live-${title}`],
    )

    return { id: submitted.rows[0]!.result.submission.id, digest }
  } finally {
    await author.end()
  }
}

async function respond(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const database = drizzle(admin as never, { schema }) as never

  if (url.pathname === '/api/token' && request.method === 'POST') {
    const body = (await request.json()) as {
      credential: string
      scopes: string[]
    }

    try {
      const token = await exchangeCredential(
        database,
        body.credential,
        body.scopes,
        {
          mintToken: (input) =>
            mintPersonalApiToken(SECRET, {
              workspaceId: input.workspaceId,
              credentialId: input.credentialId,
              userId: input.userId!,
              scopes: input.scopes,
            }),
        },
      )

      return Response.json({ token })
    } catch (error) {
      if (error instanceof CredentialError)
        return Response.json(
          { error: { code: error.code, message: error.message } },
          { status: 401 },
        )
      throw error
    }
  }

  if (url.pathname.startsWith('/api/db/')) {
    return handleProxyRequest(request, url.pathname.slice('/api/db/'.length), {
      getSession: async () => null,
      getWorkspaceForUser: async () => null,
      mintToken: async () => '',
      resolveExternalToken: (token, method, path) =>
        resolveExternalToken(database, token, SECRET, method, path),
      upstreamBaseUrl: process.env.POSTGREST_URL ?? 'http://localhost:3001',
    })
  }

  return new Response('not found', { status: 404 })
}

beforeAll(async () => {
  if (!SECRET) throw new Error('PGRST_JWT_SECRET is required for API tests.')
  admin = new Client({ connectionString: process.env.DATABASE_URL })
  await admin.connect()
  await admin.query(
    `INSERT INTO internal."user"(id,name,email,"emailVerified")
     VALUES ($1,'Python SDK live','python-sdk-live@test.invalid',true)`,
    [USER],
  )
  await admin.query(
    `INSERT INTO api.workspaces(id,slug,name) VALUES ($1,'python-sdk-live','Python SDK live')`,
    [WS],
  )
  await admin.query(
    `INSERT INTO api.workspace_memberships(workspace_id,user_id,role) VALUES ($1,$2,'owner')`,
    [WS, USER],
  )
  await admin.query(
    `INSERT INTO api.projects(id,workspace_id,key,title) VALUES ($1,$2,'sdklive','SDK live')`,
    [PROJECT, WS],
  )
  await grantFixtureProjectAccess({
    client: admin,
    workspaceId: WS,
    projectId: PROJECT,
    userId: USER,
    canEdit: true,
    canReview: true,
    canManage: true,
  })
  await admin.query(
    `INSERT INTO internal."user"(id,name,email,"emailVerified")
     VALUES ($1,'Python SDK author','python-sdk-author@test.invalid',true)`,
    [AUTHOR],
  )
  await admin.query(
    `INSERT INTO internal."session"(id,"expiresAt",token,"userId")
     VALUES ($1, now() + interval '30 days', $1, $2)`,
    [AUTHOR_SESSION, AUTHOR],
  )
  await admin.query(
    `INSERT INTO api.workspace_memberships(workspace_id,user_id,role) VALUES ($1,$2,'member')`,
    [WS, AUTHOR],
  )
  await grantFixtureProjectAccess({
    client: admin,
    workspaceId: WS,
    projectId: PROJECT,
    userId: AUTHOR,
    canEdit: true,
  })
  submissions = [
    await submitForReview('Review one'),
    await submitForReview('Review two'),
    await submitForReview('Review three'),
  ]

  const created = await createCredential(
    drizzle(admin as never, { schema }) as never,
    {
      workspaceId: WS,
      createdByUserId: USER,
      name: 'Python SDK live tests',
      scopes: VALID_SCOPES,
      kind: 'personal',
    },
  )

  credential = created.secret

  server = createServer(async (incoming, outgoing) => {
    const chunks: Buffer[] = []
    for await (const chunk of incoming) chunks.push(chunk as Buffer)
    const body = Buffer.concat(chunks)

    const headers = new Headers()
    for (const [name, value] of Object.entries(incoming.headers))
      if (typeof value === 'string') headers.set(name, value)

    const request = new Request(
      `http://${incoming.headers.host}${incoming.url ?? '/'}`,
      {
        method: incoming.method,
        headers,
        body: ['GET', 'HEAD'].includes(incoming.method ?? 'GET')
          ? undefined
          : body,
      },
    )

    const response = await respond(request).catch(
      (error) => new Response(String(error), { status: 500 }),
    )

    outgoing.writeHead(
      response.status,
      Object.fromEntries(response.headers.entries()),
    )
    outgoing.end(Buffer.from(await response.arrayBuffer()))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  server?.close()
  await admin?.end()
})

describe('Python SDK against the local API', () => {
  it('runs every live flow', async () => {
    const wanted = process.env.SHEETBASE_SDK_PYTHON
    const command = wanted
      ? [wanted, '-m', 'pytest']
      : [
          'uv',
          'run',
          '--python',
          '3.12',
          '--with',
          'pandas,httpx,pytest,pytest-asyncio',
          '--with-editable',
          'sdks/python',
          'python',
          '-m',
          'pytest',
        ]

    const child = spawn(
      command[0]!,
      [
        ...command.slice(1),
        '-q',
        '-p',
        'no:cacheprovider',
        'sdks/python/live_tests',
      ],
      {
        env: {
          ...process.env,
          SHEETBASE_LIVE_URL: baseUrl,
          SHEETBASE_LIVE_CREDENTIAL: credential,
          SHEETBASE_LIVE_WORKSPACE_ID: WS,
          SHEETBASE_LIVE_PROJECT_ID: PROJECT,
          SHEETBASE_LIVE_USER_ID: USER,
          SHEETBASE_LIVE_SUBMISSIONS: JSON.stringify(submissions),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    )

    let output = ''
    child.stdout.on('data', (chunk) => (output += String(chunk)))
    child.stderr.on('data', (chunk) => (output += String(chunk)))
    const [code] = (await once(child, 'exit')) as [number | null]

    expect(code, output).toBe(0)
    // A skipped run also exits 0; the flows must really have run.
    expect(output).toMatch(/\d+ passed/)
    expect(output).not.toMatch(/skipped/)
  }, 280_000)
})
