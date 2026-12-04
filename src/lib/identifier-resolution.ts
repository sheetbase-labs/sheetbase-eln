import { createServerFn } from '@tanstack/react-start'
import { redirect } from '@tanstack/react-router'

export type IdentifierEntity =
  | 'project'
  | 'experiment'
  | 'sample'
  | 'dataset'
  | 'instrument'
  | 'sheet'
  | 'record'
  | 'pipeline'
  | 'analysis'
  | 'review'

export interface ResolveIdentifierInput {
  entity: IdentifierEntity
  identifier: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: string): boolean {
  return UUID.test(value)
}

const resolveIdentifierFn = createServerFn({ method: 'POST' })
  .validator((input: ResolveIdentifierInput) => input)
  .handler(async ({ data }): Promise<string | null> => {
    const [{ getRequestHeaders }, { getCurrentContext }] = await Promise.all([
      import('@tanstack/react-start/server'),
      import('#/lib/current-user'),
    ])

    const context = await getCurrentContext(getRequestHeaders())

    if (!context?.workspace) return null

    const { resolveIdentifier } =
      await import('#/lib/identifier-resolution.server')

    return resolveIdentifier({
      entity: data.entity,
      identifier: data.identifier,
      workspaceId: context.workspace.id,
      userId: context.user.id,
    })
  })

export function canonicaliseIdentifierPath(
  href: string,
  from: string,
  to: string,
): string {
  const url = new URL(href, 'http://sheetbase.local')
  const escaped = from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  url.pathname = url.pathname.replace(
    new RegExp(`/${escaped}(?=/|$)`),
    `/${to}`,
  )

  return `${url.pathname}${url.search}${url.hash}`
}

type ResolveIdentifier = (
  input: ResolveIdentifierInput,
) => Promise<string | null>

const defaultResolve: ResolveIdentifier = (input) =>
  resolveIdentifierFn({ data: input })

export async function resolveIdentifierParam(
  input: { entity: IdentifierEntity; ref: string; href: string },
  resolve: ResolveIdentifier = defaultResolve,
): Promise<void> {
  if (isUuid(input.ref)) return
  const id = await resolve({ entity: input.entity, identifier: input.ref })

  if (!id || id === input.ref) return
  throw redirect({
    href: canonicaliseIdentifierPath(input.href, input.ref, id),
    replace: true,
  })
}

const recordKindFn = createServerFn({ method: 'POST' })
  .validator((input: { ref: string }) => input)
  .handler(async ({ data }): Promise<string | null> => {
    const [{ getRequestHeaders }, { getCurrentContext }] = await Promise.all([
      import('@tanstack/react-start/server'),
      import('#/lib/current-user'),
    ])

    const context = await getCurrentContext(getRequestHeaders())

    if (!context?.workspace) return null

    const { resolveRecordKind } =
      await import('#/lib/identifier-resolution.server')

    return resolveRecordKind({
      ref: data.ref,
      workspaceId: context.workspace.id,
      userId: context.user.id,
    })
  })

type ResolveRecordKind = (ref: string) => Promise<string | null>

const defaultResolveKind: ResolveRecordKind = (ref) =>
  recordKindFn({ data: { ref } })

export function experimentPathForRecordPath(
  pathname: string,
  search: string,
  hash: string,
  ref: string,
): string | null {
  const base = `/records/${encodeURIComponent(ref)}`
  const rest = pathname.startsWith(base) ? pathname.slice(base.length) : null

  if (rest === null || !(rest === '' || rest === '/' || rest === '/notebook'))
    return null

  return `/experiments/${encodeURIComponent(ref)}/notebook${search}${hash}`
}

export async function redirectExperimentRecord(
  input: { ref: string; pathname: string; search: string; hash: string },
  resolve: ResolveRecordKind = defaultResolveKind,
): Promise<void> {
  const to = experimentPathForRecordPath(
    input.pathname,
    input.search,
    input.hash,
    input.ref,
  )

  if (!to) return

  if ((await resolve(input.ref)) !== 'experiment') return
  throw redirect({ href: to, replace: true })
}
