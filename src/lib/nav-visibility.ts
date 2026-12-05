import { hasCapability } from './capability'
import type { Capability } from './capability'

export type NavVisibility = {
  roles?: readonly string[]

  capability?: Capability
}

export type NavViewer = {
  role: string | null | undefined
}

export const WORKSPACE_ADMIN_ROLES = ['owner', 'admin'] as const

export function canSeeNavItem(item: NavVisibility, viewer: NavViewer): boolean {
  const role = viewer.role ?? null

  if (item.capability && !hasCapability(role, item.capability)) return false

  if (item.roles && (role === null || !item.roles.includes(role))) return false

  return true
}

export function filterNavForRole<T extends NavVisibility>(
  items: readonly T[],
  role: string | null | undefined,
): T[] {
  return items.filter((item) => canSeeNavItem(item, { role }))
}
