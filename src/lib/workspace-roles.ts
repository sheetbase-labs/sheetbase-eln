export const WORKSPACE_WRITER_ROLES: ReadonlySet<string> = new Set([
  'owner',
  'admin',
  'member',
  'steward',
  'scientist',
  'analyst',
  'reviewer',
])

export const WORKSPACE_STAFF_ROLES: ReadonlySet<string> = new Set([
  ...WORKSPACE_WRITER_ROLES,
  'viewer',
])

export function isWorkspaceWriterRole(role: string | null | undefined) {
  return Boolean(role && WORKSPACE_WRITER_ROLES.has(role))
}

export function isWorkspaceStaffRole(role: string | null | undefined) {
  return Boolean(role && WORKSPACE_STAFF_ROLES.has(role))
}
