// @vitest-environment node
import { createServer } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { z } from 'zod'

import { handleProxyRequest } from './postgrest-proxy'

const upstream = createServer((_request, response) => {
  response.setHeader('content-type', 'application/json')
  response.end('[{"id":"r-1"}]')
})

beforeAll(async () => {
  await new Promise<void>((resolve) => upstream.listen(0, resolve))
})

afterAll(() => {
  upstream.close()
})

const listening = z.object({ port: z.number() })

it('keeps a reply readable after garbage collection', async () => {
  setFlagsFromString('--expose-gc')
  const { port } = listening.parse(upstream.address())
  const collectGarbage: () => void = runInNewContext('gc')

  for (let attempt = 0; attempt < 10; attempt++) {
    const reply = await handleProxyRequest(
      new Request('http://sheetbase.test/api/db/records?limit=1'),
      'records',
      {
        getSession: async () => ({
          user: { id: 'user-1' },
          session: { id: 'session-1' },
        }),
        getWorkspaceForUser: async () => ({ id: 'workspace-1' }),
        mintToken: async () => 'token',
        upstreamBaseUrl: `http://127.0.0.1:${port}`,
      },
    )

    await wait(5)
    collectGarbage()
    await wait(5)

    expect(await reply.json()).toEqual([{ id: 'r-1' }])
  }
})
