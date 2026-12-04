import { z } from 'zod'

export interface CreateContextSearch {
  project?: string
  experiment?: string
  sample?: string
  dataset?: string
  model?: string

  returnTo?: string
}

const KEYS = [
  'project',
  'experiment',
  'sample',
  'dataset',
  'model',
] as const satisfies readonly (keyof CreateContextSearch)[]

const contextId = z.string().min(1)

const inAppPath = z
  .string()
  .refine(
    (value) =>
      value.startsWith('/') && !value.startsWith('//') && !value.includes('\\'),
  )

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A `returnTo` arrives from a URL or a task record; this decodes it through `inAppPath` and returns only in-app paths.
export function safeReturnTo(value: unknown): string | undefined {
  const path = inAppPath.safeParse(value)

  return path.success ? path.data : undefined
}

export function parseCreateContext(
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- TanStack Router hands validateSearch the raw URL values as Record<string, unknown>; every value is decoded by contextId or safeReturnTo before use.
  search: Record<string, unknown>,
): CreateContextSearch {
  const out: CreateContextSearch = {}

  for (const key of KEYS) {
    const value = contextId.safeParse(search[key])

    if (value.success) out[key] = value.data
  }

  const returnTo = safeReturnTo(search.returnTo)

  if (returnTo) out.returnTo = returnTo

  return out
}

export function cancelTarget(
  context: CreateContextSearch,
  fallback: string,
): string {
  if (context.returnTo) return context.returnTo

  if (context.experiment)
    return `/experiments/${encodeURIComponent(context.experiment)}`

  if (context.project) return `/projects/${encodeURIComponent(context.project)}`

  return fallback
}

export function returnWithContext(
  returnTo: string,
  made: Partial<Omit<CreateContextSearch, 'returnTo'>>,
): string {
  const safe = safeReturnTo(returnTo)

  if (!safe) return returnTo
  const url = new URL(safe, 'https://return.invalid')

  for (const key of KEYS) {
    const value = made[key]

    if (value) url.searchParams.set(key, value)
  }

  return `${url.pathname}${url.search}${url.hash}`
}
