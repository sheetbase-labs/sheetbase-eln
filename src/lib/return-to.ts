import { z } from 'zod'

import { safeReturnTo } from './create-context-search'

export type ReopenTask = 'submit' | 'sign'

const TASKS: readonly ReopenTask[] = ['submit', 'sign']

export function withReopen(path: string, task: ReopenTask): string {
  const url = new URL(path, 'https://return.invalid')
  url.searchParams.set('reopen', task)

  return `${url.pathname}${url.search}${url.hash}`
}

export function reopenTaskFromSearch(
  search: { reopen?: unknown } | undefined,
): ReopenTask | undefined {
  const reopen = z.string().safeParse(search?.reopen)

  return reopen.success ? TASKS.find((task) => task === reopen.data) : undefined
}

export function reopenTaskOf(returnTo: string | undefined): ReopenTask | null {
  const safe = safeReturnTo(returnTo)

  if (!safe) return null

  const value = new URL(safe, 'https://return.invalid').searchParams.get(
    'reopen',
  )

  return TASKS.find((task) => task === value) ?? null
}

export function returnLabel(returnTo: string | undefined): string {
  const task = reopenTaskOf(returnTo)

  if (task === 'submit') return 'Back to Submit'

  if (task === 'sign') return 'Back to Sign'

  return 'Back to what you were doing'
}

export function returnToHere(task?: ReopenTask): string | undefined {
  if (typeof window === 'undefined') return undefined
  const path = `${window.location.pathname}${window.location.search}`

  return safeReturnTo(task ? withReopen(path, task) : path)
}
