import type { LinkProps } from '@tanstack/react-router'
import type { IconName } from '#/components/icons'

import { resolveSettingsAccess } from '#/lib/settings-access'
import type { SettingsAccessMap, SettingsArea } from '#/lib/settings-access'

export type SettingsPlace = 'lab' | 'workspace' | 'account'

export const settingsPlaces: readonly { key: SettingsPlace; label: string }[] =
  [
    { key: 'lab', label: 'Lab setup' },
    { key: 'workspace', label: 'Workspace' },
    { key: 'account', label: 'Account' },
  ]

export type SettingsNavItem = {
  label: string
  link: LinkProps
  match: (path: string) => boolean

  place: SettingsPlace

  cluster?: string

  area?: SettingsArea

  alwaysFor?: readonly string[]

  icon?: IconName
}

const SIGNING_ROLES = [
  'owner',
  'admin',
  'steward',
  'member',
  'scientist',
  'analyst',
  'reviewer',
] as const

export function isSigningRole(role: string): boolean {
  return SIGNING_ROLES.some((signingRole) => signingRole === role)
}

const PEOPLE = 'People and access'
const POLICY = 'Policy'
const HEALTH = 'Health and data'

const MODEL_ROLES = ['owner', 'admin', 'steward'] as const

export const settingsLabNav: SettingsNavItem[] = [
  {
    place: 'lab',
    label: 'Models',
    icon: 'schema',
    link: { to: '/models' },
    match: (p) => p === '/models' || p.startsWith('/models/'),
    alwaysFor: MODEL_ROLES,
  },
  {
    place: 'lab',
    label: 'Storage locations',
    icon: 'box',
    link: { to: '/settings/lab/storage' },
    match: (p) => p.startsWith('/settings/lab/storage'),
    area: 'storage',
  },
  {
    place: 'lab',
    label: 'Data check',
    icon: 'checkCircle',
    link: { to: '/settings/lab/data-check' },
    match: (p) => p.startsWith('/settings/lab/data-check'),
    alwaysFor: MODEL_ROLES,
  },
  {
    place: 'lab',
    label: 'Units',
    icon: 'calculator',
    link: { to: '/settings/lab/units' },
    match: (p) => p.startsWith('/settings/lab/units'),
    area: 'storage',
  },
  {
    place: 'lab',
    label: 'Setup file',
    icon: 'download',
    link: { to: '/settings/lab/setup-file' },
    match: (p) => p.startsWith('/settings/lab/setup-file'),
    area: 'general',
  },
  {
    place: 'lab',
    label: 'Move your lab in',
    icon: 'upload',
    link: { to: '/settings/lab/move-in' },
    match: (p) => p.startsWith('/settings/lab/move-in'),
    area: 'general',
  },
  {
    place: 'lab',
    label: 'Term lists',
    icon: 'list',
    link: { to: '/settings/lab/term-lists' },
    match: (p) => p.startsWith('/settings/lab/term-lists'),
    alwaysFor: MODEL_ROLES,
  },
  {
    place: 'lab',
    label: 'Label templates',
    icon: 'tag',
    link: { to: '/settings/lab/labels' },
    match: (p) => p.startsWith('/settings/lab/labels'),
    area: 'storage',
  },
  {
    place: 'lab',
    label: 'Sample release',
    icon: 'checkCircle',
    link: { to: '/settings/lab/release' },
    match: (p) => p.startsWith('/settings/lab/release'),
    area: 'storage',
  },
  {
    place: 'lab',
    label: 'Sample workflows',
    icon: 'pipeline',
    link: { to: '/settings/lab/workflows' },
    match: (p) => p.startsWith('/settings/lab/workflows'),
    area: 'storage',
  },
  {
    place: 'lab',
    label: 'Record workflows',
    icon: 'pipeline',
    link: { to: '/settings/lab/record-workflows' },
    match: (p) => p.startsWith('/settings/lab/record-workflows'),
    area: 'workflows',
  },
  {
    place: 'lab',
    label: 'Milestone templates',
    icon: 'calendar',
    link: { to: '/settings/lab/milestone-templates' },
    match: (p) => p.startsWith('/settings/lab/milestone-templates'),
    area: 'general',
  },
  {
    place: 'lab',
    label: 'Sheet layouts',
    icon: 'template',
    link: { to: '/settings/lab/sheet-layouts' },
    match: (p) =>
      p.startsWith('/settings/lab/sheet-layouts') ||
      p.startsWith('/sheet-definitions/'),
    alwaysFor: MODEL_ROLES,
  },
  {
    place: 'lab',
    label: 'Instruments and parsers',
    icon: 'cpu',
    link: { to: '/settings/lab/instruments' },
    match: (p) => p.startsWith('/settings/lab/instruments'),
    area: 'instruments',
  },
  {
    place: 'lab',
    label: 'Retention and holds',
    icon: 'archive',
    link: { to: '/settings/lab/retention' },
    match: (p) => p.startsWith('/settings/lab/retention'),
    area: 'general',
  },
  {
    place: 'lab',
    label: 'Scheduled reports',
    icon: 'report',
    link: { to: '/settings/lab/reports' },
    match: (p) => p.startsWith('/settings/lab/reports'),
    area: 'general',
  },
  {
    place: 'lab',
    label: 'Sidebar',
    icon: 'panelLeft',
    link: { to: '/settings/lab/sidebar' },
    match: (p) => p.startsWith('/settings/lab/sidebar'),
    area: 'general',
  },
]

export const settingsWorkspaceNav: SettingsNavItem[] = [
  {
    place: 'workspace',
    cluster: PEOPLE,
    label: 'Members and roles',
    icon: 'user',
    link: { to: '/settings/workspace/members' },
    match: (p) =>
      p.startsWith('/settings/workspace/members') ||
      p.startsWith('/settings/workspace/joining') ||
      p.startsWith('/settings/workspace/roles'),
    area: 'members',
  },
  {
    place: 'workspace',
    cluster: PEOPLE,
    label: 'Project access',
    icon: 'lock',
    link: { to: '/settings/workspace/access' },
    match: (p) => p.startsWith('/settings/workspace/access'),
    area: 'access',
  },
  {
    place: 'workspace',
    cluster: PEOPLE,
    label: 'Clients',
    icon: 'userCheck',
    link: { to: '/settings/workspace/clients' },
    match: (p) => p.startsWith('/settings/workspace/clients'),
    area: 'clients',
  },
  {
    place: 'workspace',
    cluster: POLICY,
    label: 'General',
    icon: 'settings',
    link: { to: '/settings/workspace' },
    match: (p) => p === '/settings/workspace' || p === '/settings/workspace/',
    area: 'general',
  },
  {
    place: 'workspace',
    cluster: POLICY,
    label: 'Electronic signatures',
    icon: 'squarePen',
    link: { to: '/settings/workspace/signatures' },
    match: (p) => p.startsWith('/settings/workspace/signatures'),
    area: 'signatures',
  },
  {
    place: 'workspace',
    cluster: POLICY,
    label: 'AI',
    icon: 'spark',
    link: { to: '/settings/workspace/ai' },
    match: (p) => p.startsWith('/settings/workspace/ai'),
    area: 'ai',
  },
  {
    place: 'workspace',
    cluster: HEALTH,
    label: 'Integrations',
    icon: 'plug',
    link: { to: '/settings/workspace/integrations' },
    match: (p) => p.startsWith('/settings/workspace/integrations'),
    area: 'integrations',
  },
  {
    place: 'workspace',
    cluster: HEALTH,
    label: 'Plugins',
    icon: 'puzzle',
    link: { to: '/settings/workspace/plugins' },
    match: (p) => p.startsWith('/settings/workspace/plugins'),

    area: 'general',
  },
  {
    place: 'workspace',
    cluster: HEALTH,
    label: 'Open data',
    icon: 'share',
    link: { to: '/settings/workspace/open-data' },
    match: (p) => p.startsWith('/settings/workspace/open-data'),
    area: 'integrations',
  },
  {
    place: 'workspace',
    cluster: HEALTH,
    label: 'Audit and retention',
    icon: 'history',
    link: { to: '/settings/workspace/audit' },
    match: (p) =>
      p.startsWith('/settings/workspace/audit') ||
      p.startsWith('/settings/workspace/validation'),
    area: 'audit',
  },
  {
    place: 'workspace',
    cluster: HEALTH,
    label: 'Usage',
    icon: 'barChart',
    link: { to: '/settings/workspace/usage' },
    match: (p) => p.startsWith('/settings/workspace/usage'),
    area: 'usage',
  },
  {
    place: 'workspace',
    cluster: HEALTH,
    label: 'Diagnostics',
    icon: 'monitor',
    link: { to: '/settings/workspace/diagnostics' },
    match: (p) => p.startsWith('/settings/workspace/diagnostics'),
    area: 'diagnostics',
  },
  {
    place: 'workspace',
    cluster: HEALTH,
    label: 'Backups and export',
    icon: 'download',
    link: { to: '/settings/workspace/backups' },
    match: (p) => p.startsWith('/settings/workspace/backups'),
    area: 'backups',
  },
]

export const settingsAccountNav: SettingsNavItem[] = [
  {
    place: 'account',
    label: 'Profile',
    icon: 'user',
    link: { to: '/settings/account/profile' },
    match: (p) => p.startsWith('/settings/account/profile'),
  },
  {
    place: 'account',
    label: 'My signature',
    icon: 'squarePen',
    link: { to: '/settings/account/signature' },
    match: (p) => p.startsWith('/settings/account/signature'),
    alwaysFor: SIGNING_ROLES,
  },
  {
    place: 'account',
    label: 'Out of office',
    icon: 'calendar',
    link: { to: '/settings/account/away' },
    match: (p) => p.startsWith('/settings/account/away'),
  },
  {
    place: 'account',
    label: 'Lab watchers',
    icon: 'bookmark',
    link: { to: '/settings/account/watchers' },
    match: (p) => p.startsWith('/settings/account/watchers'),
  },
  {
    place: 'account',
    label: 'AI preferences',
    icon: 'spark',
    link: { to: '/settings/account/ai-preferences' },
    match: (p) => p.startsWith('/settings/account/ai-preferences'),
  },
  {
    place: 'account',
    label: 'Notifications',
    icon: 'bell',
    link: { to: '/settings/account/notifications' },
    match: (p) => p.startsWith('/settings/account/notifications'),
  },
  {
    place: 'account',
    label: 'API and SDK',
    icon: 'code',
    link: { to: '/settings/account/api' },
    match: (p) => p.startsWith('/settings/account/api'),
  },
]

const ALL_ITEMS = [
  ...settingsLabNav,
  ...settingsWorkspaceNav,
  ...settingsAccountNav,
]

export function canOpenSettingsItem(
  item: SettingsNavItem,
  role: string | null | undefined,
  access: SettingsAccessMap,
): boolean {
  if (!item.area && !item.alwaysFor) return true

  if (item.alwaysFor && role && item.alwaysFor.includes(role)) return true

  return item.area ? access[item.area] !== 'none' : false
}

export function settingsItemForPath(path: string): SettingsNavItem | undefined {
  return ALL_ITEMS.find((i) => i.match(path))
}

export function settingsPlaceForPath(path: string): SettingsPlace | undefined {
  return settingsItemForPath(path)?.place
}

export function settingsNavForRole(
  role: string | null | undefined,
  access: SettingsAccessMap = resolveSettingsAccess(role),
): Record<SettingsPlace, SettingsNavItem[]> {
  const open = (items: SettingsNavItem[]) =>
    items.filter((i) => canOpenSettingsItem(i, role, access))

  return {
    lab: open(settingsLabNav),
    workspace: open(settingsWorkspaceNav),
    account: open(settingsAccountNav),
  }
}

export function settingsHomePath(
  role: string | null | undefined,
  access: SettingsAccessMap = resolveSettingsAccess(role),
): string {
  const nav = settingsNavForRole(role, access)

  const first = [...nav.workspace, ...nav.lab, ...nav.account].find((i) =>
    String(i.link.to).startsWith('/settings'),
  )

  return first?.link.to ?? '/settings/account/profile'
}
