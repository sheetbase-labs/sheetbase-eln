export type RoomScope = 'room:read' | 'room:write'

export type RoomPermissions = readonly RoomScope[]

export type WorkspaceRole =
  | 'owner'
  | 'admin'
  | 'member'
  | 'steward'
  | 'scientist'
  | 'analyst'
  | 'reviewer'
  | 'viewer'

const WRITER_ROLES: ReadonlySet<string> = new Set([
  'owner',
  'admin',
  'member',
  'steward',
  'scientist',
  'analyst',
  'reviewer',
])

export type ObjectAccessState = 'writable' | 'read_only'

export const READ_ONLY_ROOM_SCOPES: RoomPermissions = ['room:read']

export function roomPermissionsForRole(
  role: string,
  objectState: ObjectAccessState = 'writable',
): RoomPermissions {
  if (objectState === 'read_only') {
    return READ_ONLY_ROOM_SCOPES
  }

  if (role === 'viewer') {
    return READ_ONLY_ROOM_SCOPES
  }

  if (!WRITER_ROLES.has(role)) return []

  return ['room:write']
}

export interface CollaborationMembership {
  role: string
  suspendedAt: Date | null
}

export type CollaborationAccessResult =
  | { ok: true; permissions: RoomPermissions; role: string }
  | { ok: false; reason: 'no_membership' | 'suspended' | 'unknown_role' }

export function accessForMembership(
  membership: CollaborationMembership | null,
): CollaborationAccessResult {
  if (!membership) return { ok: false, reason: 'no_membership' }

  if (membership.suspendedAt) return { ok: false, reason: 'suspended' }
  const permissions = roomPermissionsForRole(membership.role)

  if (permissions.length === 0) {
    return { ok: false, reason: 'unknown_role' }
  }

  return { ok: true, permissions, role: membership.role }
}

export function canCommentInRoom(role: string): boolean {
  return canWriteInRoom(roomPermissionsForRole(role))
}

export function canWriteInRoom(permissions: RoomPermissions): boolean {
  return permissions.includes('room:write')
}
