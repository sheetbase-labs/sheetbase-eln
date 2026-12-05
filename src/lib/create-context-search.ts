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

export function safeReturnTo<Value>(value: Value): string | undefined {
  const path = inAppPath.safeParse(value)

  return path.success ? path.data : undefined
}

const searchParams = z.record(z.string(), z.json())

export function parseCreateContext<Value>(search: Value): CreateContextSearch {
  const out: CreateContextSearch = {}
  const parsed = searchParams.safeParse(search)
  const params = parsed.success ? parsed.data : {}

  for (const key of KEYS) {
    const value = contextId.safeParse(params[key])

    if (value.success) out[key] = value.data
  }

  const returnTo = safeReturnTo(params.returnTo)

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
