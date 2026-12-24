import { z } from 'zod'

import { isBatchableRead } from './batchable-reads'

export const BATCH_URL = '/api/db-batch'

export const UNBATCHED_FLAG = '__sheetbaseUnbatchedReads'

export const BATCH_WINDOW_MS = 6

export const BATCH_MAX_READS = 40

export interface BatchReadInput {
  path: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: string
}

const batchResponse = z.object({
  results: z.array(
    z.object({
      status: z.number().int(),
      body: z.string(),
      contentRange: z.string().nullable(),
      retryAfter: z.string().nullable().optional(),
    }),
  ),
})

interface Waiting {
  read: BatchReadInput
  alone: () => Promise<Response>
  settle: (response: Response) => void
  fail: (error: Error) => void
}

let enabled = false
let waiting: Waiting[] = []
let timer: ReturnType<typeof setTimeout> | null = null

export function enableReadBatching(): void {
  if (UNBATCHED_FLAG in globalThis) return

  enabled = true
}

export function resetReadBatching(): void {
  enabled = false
  waiting = []

  if (timer) clearTimeout(timer)
  timer = null
}

export function readBatchingEnabled(): boolean {
  return enabled
}

function responseFor(
  status: number,
  body: string,
  contentRange: string | null,
  retryAfter?: string | null,
): Response {
  const headers = new Headers({ 'content-type': 'application/json' })

  if (contentRange) headers.set('content-range', contentRange)

  if (retryAfter) headers.set('retry-after', retryAfter)

  const bodyless = status === 204 || status === 205 || status === 304

  return new Response(bodyless ? null : body, { status, headers })
}

async function flushGroup(
  group: Waiting[],
  send: (url: string, init: RequestInit) => Promise<Response>,
  stamp: (headers: Headers) => void,
): Promise<void> {
  const headers = new Headers({
    'content-type': 'application/json',
    accept: 'application/json',
  })

  stamp(headers)

  try {
    const response = await send(BATCH_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ reads: group.map((entry) => entry.read) }),
    })

    if (response.status === 404 || response.status === 405) {
      await Promise.all(
        group.map((entry) => entry.alone().then(entry.settle, entry.fail)),
      )

      return
    }

    if (!response.ok) {
      const text = await response.text()

      group.forEach((entry) =>
        entry.settle(
          responseFor(
            response.status,
            text,
            response.headers.get('content-range'),
            response.headers.get('retry-after'),
          ),
        ),
      )

      return
    }

    const parsed = batchResponse.safeParse(await response.json())

    if (!parsed.success || parsed.data.results.length !== group.length) {
      await Promise.all(
        group.map((entry) => entry.alone().then(entry.settle, entry.fail)),
      )

      return
    }

    parsed.data.results.forEach((result, index) =>
      group[index].settle(
        responseFor(
          result.status,
          result.body,
          result.contentRange,
          result.retryAfter,
        ),
      ),
    )
  } catch (error) {
    const failure = error instanceof Error ? error : new Error(String(error))

    group.forEach((entry) => entry.fail(failure))
  }
}

export function queueRead(
  read: BatchReadInput,
  alone: () => Promise<Response>,
  send: (url: string, init: RequestInit) => Promise<Response>,
  stamp: (headers: Headers) => void,
): Promise<Response> | null {
  if (!enabled || !isBatchableRead(read.method, read.path)) return null

  return new Promise<Response>((settle, fail) => {
    waiting.push({ read, alone, settle, fail })

    if (timer) return

    timer = setTimeout(() => {
      const entries = waiting

      waiting = []
      timer = null

      if (entries.length === 1) {
        entries[0].alone().then(entries[0].settle, entries[0].fail)

        return
      }

      for (let start = 0; start < entries.length; start += BATCH_MAX_READS) {
        void flushGroup(
          entries.slice(start, start + BATCH_MAX_READS),
          send,
          stamp,
        )
      }
    }, BATCH_WINDOW_MS)
  })
}
