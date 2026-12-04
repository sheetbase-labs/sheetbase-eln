import type { WorkspaceRole } from './workspace-admin'

export const CAPABILITIES = [
  'workspace.admin',
  'schema.edit',
  'schema.publish',
  'schema.retire',
  'record.link',
  'record.create',
  'instance.upgrade',
  'integrations.manage',
  'pipelines.manage',
  'extensions.manage',
  'instrument.manage',
  'calibration.record',
] as const

export type Capability = (typeof CAPABILITIES)[number]

const GOVERNED_SCHEMA_ROLES: ReadonlySet<string> = new Set([
  'owner',
  'admin',
  'steward',
])

const MEMBER_CLASS_ROLES: ReadonlySet<string> = new Set([
  'owner',
  'admin',
  'member',
  'steward',
  'scientist',
  'analyst',
  'reviewer',
])

const CALIBRATION_ROLES: ReadonlySet<string> = new Set([
  'owner',
  'admin',
  'steward',
  'scientist',
  'member',
])

export function capabilitiesForRole(role: WorkspaceRole): Capability[] {
  return CAPABILITIES.filter((capability) => hasCapability(role, capability))
}

export function hasCapability(
  role: string | null | undefined,
  capability: Capability,
): boolean {
  if (!role) return false

  switch (capability) {
    case 'workspace.admin':
      return role === 'owner'
    case 'schema.edit':
    case 'schema.publish':
    case 'schema.retire':
      return GOVERNED_SCHEMA_ROLES.has(role)
    case 'record.link':
    case 'record.create':
    case 'instance.upgrade':
      return MEMBER_CLASS_ROLES.has(role)
    case 'integrations.manage':
    case 'pipelines.manage':
      return GOVERNED_SCHEMA_ROLES.has(role)

    case 'extensions.manage':
      return role === 'owner' || role === 'admin'

    case 'instrument.manage':
      return GOVERNED_SCHEMA_ROLES.has(role)

    case 'calibration.record':
      return CALIBRATION_ROLES.has(role)
    default:
      return false
  }
}
