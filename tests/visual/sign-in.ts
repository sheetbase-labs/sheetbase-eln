import { createHmac, randomUUID } from 'node:crypto'

import { config } from 'dotenv'
import { Client } from 'pg'
import type { Page } from 'playwright/test'

config({ path: ['.env.local', '.env'] })

export async function signInAsDesignUser(
  page: Page,
  userId: string,

  options: { sessionId?: string; batchReads?: boolean } = {},
): Promise<void> {
  if (!options.batchReads)
    await page.addInitScript(() =>
      Reflect.set(globalThis, '__sheetbaseUnbatchedReads', true),
    )

  const secret = process.env.BETTER_AUTH_SECRET
  const databaseUrl = process.env.DATABASE_URL
  if (!secret || !databaseUrl) {
    throw new Error(
      'BETTER_AUTH_SECRET and DATABASE_URL are required to sign in for parity',
    )
  }

  const token = options.sessionId ?? `parity-${userId}-${randomUUID()}`
  const client = new Client({ connectionString: databaseUrl })
  await client.connect()
  try {
    await client.query(
      `insert into internal.session(id, token, "userId", "expiresAt")
       values ($1, $2, $3, now() + interval '12 hours')
       on conflict (id) do update
         set token = excluded.token,
             "userId" = excluded."userId",
             "expiresAt" = excluded."expiresAt"`,
      [token, token, userId],
    )
  } finally {
    await client.end()
  }

  const signature = createHmac('sha256', secret)
    .update(token, 'utf8')
    .digest('base64')

  await page.context().addCookies([
    {
      name: '__Secure-better-auth.session_token',
      value: `${token}.${signature}`,
      domain: '127.0.0.1',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'None',
    },
  ])
}
