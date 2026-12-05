export const DATA_ACCESS_ROLE_OPTIONS = [
  { role: 'owner', label: 'Owner' },
  { role: 'admin', label: 'Admin' },
  { role: 'steward', label: 'Data steward' },
  { role: 'scientist', label: 'Scientist' },
  { role: 'analyst', label: 'Analyst' },
  { role: 'reviewer', label: 'Reviewer' },
  { role: 'viewer', label: 'Viewer' },
] as const

export type DataAccessRole = (typeof DATA_ACCESS_ROLE_OPTIONS)[number]['role']

export const DEFAULT_DATA_ACCESS_ROLES: readonly string[] = ['steward']

export const ALWAYS_DATA_ACCESS_ROLES: readonly string[] = ['owner', 'admin']

export function hasDataAccess(
  role: string | null | undefined,
  roles: readonly string[] | null | undefined,
): boolean {
  if (!role) return false

  if (ALWAYS_DATA_ACCESS_ROLES.includes(role)) return true

  return (roles ?? DEFAULT_DATA_ACCESS_ROLES).includes(role)
}
