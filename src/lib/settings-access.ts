import { z } from 'zod'

export const SETTINGS_AREAS = [
  'general',
  'ai',
  'members',
  'signatures',
  'clients',
  'instruments',
  'integrations',
  'storage',
  'access',
  'audit',
  'diagnostics',
  'usage',
  'backups',
  'workflows',
] as const

export type SettingsArea = (typeof SETTINGS_AREAS)[number]

export const SETTINGS_AREA_LABELS: Record<SettingsArea, string> = {
  general: 'General',
  ai: 'AI',
  members: 'Members and roles',
  signatures: 'Electronic signatures',
  clients: 'Clients',
  instruments: 'Instruments and parsers',
  integrations: 'Integrations',
  storage: 'Storage and labels',
  access: 'Project access',
  audit: 'Audit and retention',
  diagnostics: 'Diagnostics',
  usage: 'Usage',
  backups: 'Backups and export',
  workflows: 'Workflows',
}

export const SETTINGS_ACCESS_ROLES = [
  'admin',
  'steward',
  'scientist',
  'analyst',
  'reviewer',
  'viewer',
] as const

export type SettingsAccessRole = (typeof SETTINGS_ACCESS_ROLES)[number]

export const SETTINGS_LEVELS = ['none', 'view', 'manage'] as const

export type SettingsLevel = (typeof SETTINGS_LEVELS)[number]

export type SettingsAccessMap = Record<SettingsArea, SettingsLevel>

const settingsAccessMapSchema = z.record(
  z.enum(SETTINGS_AREAS),
  z.enum(SETTINGS_LEVELS),
)

export interface SettingsAccessRow {
  area: string
  role: string
  level: string
}

const STEWARD_AREAS: ReadonlySet<SettingsArea> = new Set([
  'instruments',
  'integrations',
  'storage',
])

export function defaultSettingsLevel(
  area: SettingsArea,
  role: string | null | undefined,
): SettingsLevel {
  if (role === 'owner' || role === 'admin') return 'manage'

  if (role === 'steward' && STEWARD_AREAS.has(area)) return 'manage'

  return 'none'
}

export const MEMBER_CLASS_ROLES = ['member', 'scientist'] as const

function asLevel(value: string): SettingsLevel | null {
  return value === 'none' || value === 'view' || value === 'manage'
    ? value
    : null
}

/** The key a custom role's choices are stored under. */
export function customRoleKey(id: string): string {
  return `custom:${id}`
}

export function settingsLevelFor(
  area: SettingsArea,
  role: string | null | undefined,
  rows: readonly SettingsAccessRow[] = [],
  customRoleId?: string | null,
): SettingsLevel {
  if (role === 'owner') return 'manage'

  if (!role || role === 'client_viewer') return 'none'

  // A custom role's own choice wins; without one the role it starts from decides.
  const own = customRoleId
    ? rows.find(
        (r) => r.area === area && r.role === customRoleKey(customRoleId),
      )
    : undefined

  const ownLevel = own && asLevel(own.level)

  if (ownLevel) return ownLevel
  const stored = rows.find((r) => r.area === area && r.role === role)

  return (stored && asLevel(stored.level)) || defaultSettingsLevel(area, role)
}

export function resolveSettingsAccess(
  role: string | null | undefined,
  rows: readonly SettingsAccessRow[] = [],
  customRoleId?: string | null,
): SettingsAccessMap {
  return settingsAccessMapSchema.parse(
    Object.fromEntries(
      SETTINGS_AREAS.map((area) => [
        area,
        settingsLevelFor(area, role, rows, customRoleId),
      ]),
    ),
  )
}

export function settingsAccessOf(
  workspace:
    | { role?: string | null; settingsAccess?: SettingsAccessMap | undefined }
    | null
    | undefined,
): SettingsAccessMap {
  return workspace?.settingsAccess ?? resolveSettingsAccess(workspace?.role)
}

export function settingsLevelOf(
  workspace: Parameters<typeof settingsAccessOf>[0],
  area: SettingsArea,
): SettingsLevel {
  return settingsAccessOf(workspace)[area]
}

export function canManageSettings(
  workspace: Parameters<typeof settingsAccessOf>[0],
  area: SettingsArea,
): boolean {
  return settingsLevelOf(workspace, area) === 'manage'
}

export function canOpenSettings(
  workspace: Parameters<typeof settingsAccessOf>[0],
  area: SettingsArea,
): boolean {
  return settingsLevelOf(workspace, area) !== 'none'
}

export const SETTINGS_LEVEL_LABELS: Record<SettingsLevel, string> = {
  none: 'None',
  view: 'View',
  manage: 'Manage',
}

export const ROLE_PLAIN_DESCRIPTIONS: Record<string, string> =
  Object.fromEntries([
    [
      'owner',
      'Runs the workspace. Always has full access to every setting and can’t be locked out.',
    ],
    [
      'admin',
      'Sets up the workspace, its people and its settings. Can’t sign records they didn’t author or review.',
    ],
    [
      'steward',
      'Looks after the data: models, measurement tables, instruments (registering them and recording calibrations), parsers, and integrations.',
    ],
    [
      'scientist',
      'Creates and edits experiments, samples and datasets in their projects. Signs as author.',
    ],
    [
      'analyst',
      'Works with datasets and analyses in their projects, and records results.',
    ],
    [
      'reviewer',
      'Everything a scientist can do, plus reviews and signs other people’s records.',
    ],
    ['viewer', 'Reads, copies, exports and comments. Can’t change anything.'],
    [
      'client_viewer',
      'An outside client. Sees only the approved records shared with them.',
    ],
  ])

export const WORK_PERMISSIONS = [
  'comments',
  'records',
  'experiments',
  'sheets',
  'samples',
  'datasets',
  'planning',
  'protocols',
  'reports',
  'approvals',
  'client_sharing',
  'runs',
  'parsers',
] as const

export type WorkPermission = (typeof WORK_PERMISSIONS)[number]

const WORK_DEFAULT_ROLES: ReadonlySet<string> = new Set([
  'owner',
  'admin',
  'member',
  'steward',
  'scientist',
  'analyst',
  'reviewer',
])

export function workPermissionAllowed(
  permission: WorkPermission,
  role: string | null | undefined,
  rows: readonly SettingsAccessRow[] = [],
  customRoleId?: string | null,
): boolean {
  if (role === 'owner') return true

  if (!role || role === 'client_viewer') return false

  const own = customRoleId
    ? rows.find(
        (r) =>
          r.area === `work_${permission}` &&
          r.role === customRoleKey(customRoleId),
      )
    : undefined

  if (own) return own.level === 'manage'

  const stored = rows.find(
    (r) => r.area === `work_${permission}` && r.role === role,
  )

  if (stored) return stored.level === 'manage'

  return WORK_DEFAULT_ROLES.has(role)
}
