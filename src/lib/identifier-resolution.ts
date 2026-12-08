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
