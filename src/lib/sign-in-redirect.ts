import { z } from 'zod'

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Route validators and public callers provide raw URL input; decode strings here before checking rooted-path safety.
export function safeNextPath(value: unknown): string | undefined {
  const path = z.string().safeParse(value)

  if (!path.success || !path.data.startsWith('/')) return undefined

  if (path.data.startsWith('//') || path.data.includes('\\')) return undefined

  for (const char of path.data) {
    const code = char.charCodeAt(0)

    if (code < 0x20 || code === 0x7f) return undefined
  }

  return path.data
}

export function signInRedirect(location: { href: string }) {
  const next = safeNextPath(location.href)

  return {
    to: '/sign-in' as const,
    search:
      next && next !== '/' && !next.startsWith('/sign-in') ? { next } : {},
  }
}
