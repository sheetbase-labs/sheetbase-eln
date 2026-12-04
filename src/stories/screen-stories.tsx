import { useEffect, useMemo, useRef } from 'react'
import { QueryClient } from '@tanstack/react-query'
import { createRootRoute, createRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { DataClientError } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'

export function screenRoutes(
  mount: string,

  links: readonly string[] = [],
) {
  const root = createRootRoute()

  return root.addChildren(
    [mount, ...links].map((path) =>
      createRoute({
        path,
        getParentRoute: () => root,
        component: () => null,
      }),
    ),
  )
}

export type ReadSeed = { key: readonly unknown[]; value: unknown }

export interface FailedRead {
  key: readonly unknown[]
  kind: 'denied' | 'error'
  message?: string
}

export type UnseededRead = 'pending' | 'denied' | 'error'

function readBehaviour(
  read: UnseededRead,
  failureMessage: string,
): () => Promise<never> {
  return () => {
    if (read === 'pending') return new Promise(() => {})

    if (read === 'denied') {
      return Promise.reject(
        new DataClientError('permission_denied', 'Permission denied', 403),
      )
    }

    return Promise.reject(new Error(failureMessage))
  }
}

export function screenQueryClient({
  data = [],
  read = 'pending',
  failureMessage = 'The workspace connection failed.',
}: {
  data?: ReadSeed[]
  read?: UnseededRead
  failureMessage?: string
} = {}): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,

        refetchOnMount: false,
        refetchOnWindowFocus: false,
        refetchOnReconnect: false,
        retryOnMount: false,
        queryFn: readBehaviour(read, failureMessage),
      },
    },
  })

  for (const seed of data) client.setQueryData(seed.key, seed.value)

  return client
}

export function holdRead(
  client: QueryClient,
  key: readonly unknown[],
  read: UnseededRead = 'pending',
  failureMessage = 'The workspace connection failed.',
): void {
  if (client.getQueryData(key) !== undefined) {
    throw new Error(
      `holdRead: the read ${JSON.stringify(key)} is already seeded with data.`,
    )
  }

  void client.prefetchQuery({
    queryKey: key,
    queryFn: readBehaviour(read, failureMessage),
  })
}

export function infinitePage<T>(page: T, pageParams: unknown[] = [undefined]) {
  return { pages: [page], pageParams }
}

export type ClientRead =
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- A story fixture is written as the screen's own wire contract (WorkspaceRecordModel, ApprovalRequest, ...), which this harness cannot name; the screen decodes it exactly as it decodes a real response.
  UnseededRead | readonly unknown[] | Record<string, unknown>

export function stubDataClient(
  reads: Record<string, ClientRead> = {},
): DataClient {
  const answer = (name: string) => {
    if (!Object.hasOwn(reads, name)) {
      return Promise.reject(
        new Error(`This story answers no read named ${name}.`),
      )
    }

    const read = reads[name]

    if (read === 'pending' || read === 'denied' || read === 'error') {
      return readBehaviour(read, 'The workspace connection failed.')()
    }

    return Promise.resolve(read)
  }

  const refuse = () =>
    Promise.reject(new Error('A story never reaches the server.'))

  return {
    list: <T,>(resource: string) => {
      // SAFETY: a story writes each fixture as the row type its screen reads, and only names the read here.
      return answer(resource) as Promise<T[]>
    },
    count: refuse,
    rpc: <T,>(name: string) => {
      // SAFETY: a story writes each fixture as the value its screen reads, and only names the read here.
      return answer(name) as Promise<T>
    },
    insert: refuse,
    patch: refuse,
    remove: refuse,
  }
}

export type DataClientStub = {
  rpc?: DataClient['rpc']
  list?: DataClient['list']
}

export function StubDataClient({
  stub,
  children,
}: {
  stub: DataClientStub
  children: React.ReactNode
}) {
  const saved = useRef<DataClientStub | null>(null)
  const applied = useRef<DataClientStub | null>(null)

  const install = () => {
    const client = notebookDataClient
    saved.current ??= {}

    if (stub.rpc) {
      saved.current.rpc ??= client.rpc
      client.rpc = stub.rpc
    }

    if (stub.list) {
      saved.current.list ??= client.list
      client.list = stub.list
    }

    applied.current = stub
  }

  if (applied.current !== stub) install()

  useEffect(() => {
    if (applied.current !== stub) install()

    return () => {
      const client = notebookDataClient

      if (saved.current?.rpc) client.rpc = saved.current.rpc

      if (saved.current?.list) client.list = saved.current.list
      saved.current = null
      applied.current = null
    }
  }, [stub])

  return <>{children}</>
}

const deniedResponse = () =>
  new Response(
    JSON.stringify({
      error: { category: 'permission_denied', message: 'Permission denied' },
    }),
    { status: 403, headers: { 'content-type': 'application/json' } },
  )

const failedResponse = (message: string) =>
  new Response(
    JSON.stringify({ error: { category: 'upstream_error', message } }),
    { status: 500, headers: { 'content-type': 'application/json' } },
  )

function requestPath(input: RequestInfo | URL): string {
  const text = z.string().safeParse(input)

  if (text.success) return text.data

  const url = z.instanceof(URL).safeParse(input)

  if (url.success) return url.data.pathname

  return z.instanceof(Request).parse(input).url
}

function installApiReads(read: UnseededRead, message: string): () => void {
  const original = window.fetch
  window.fetch = (input, init) => {
    if (!requestPath(input).startsWith('/api/')) {
      return original.call(window, input, init)
    }

    if (read === 'pending') return new Promise<Response>(() => {})

    if (read === 'denied') return Promise.resolve(deniedResponse())

    return Promise.resolve(failedResponse(message))
  }

  return () => {
    window.fetch = original
  }
}

export const withApiReads =
  (read: UnseededRead, message = 'The workspace connection failed.') =>
  (Story: () => React.ReactNode) => (
    <ApiReads read={read} message={message}>
      <Story />
    </ApiReads>
  )

function ApiReads({
  read,
  message,
  children,
}: {
  read: UnseededRead
  message: string
  children: React.ReactNode
}) {
  const restore = useMemo(() => installApiReads(read, message), [read, message])
  useEffect(() => restore, [restore])

  return <>{children}</>
}
