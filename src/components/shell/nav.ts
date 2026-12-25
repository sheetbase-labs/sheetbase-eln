import type { LinkProps } from '@tanstack/react-router'
import type { IconName } from '#/components/icons'
import type { NavVisibility } from '#/lib/nav-visibility'
import { t } from '#/copy'

export type NavItem = NavVisibility & {
  key: string
  label: string
  icon: IconName
  link: LinkProps
  count?: string
}

export function isHomePage(pathname: string): boolean {
  return pathname === '/'
}

export const primaryNav: NavItem[] = [
  { key: 'home', label: 'Home', icon: 'home', link: { to: '/' } },
  { key: 'inbox', label: 'Inbox', icon: 'inbox', link: { to: '/inbox' } },

  {
    key: 'search',
    label: 'Search',
    icon: 'search',
    link: { to: '/search', search: { builder: true } },
  },
  {
    key: 'schedule',
    label: 'Schedule',
    icon: 'calendar',
    link: { to: '/schedule' },
  },
]

export type NavGroupKey = 'work' | 'lab' | 'data' | 'methods' | 'plugins'

export interface NavGroup {
  key: NavGroupKey
  label: string
  items: NavItem[]
}

export const navGroups: NavGroup[] = [
  {
    key: 'work',
    label: t('settings.shell.nav.groups.work'),
    items: [
      { key: 'agent', label: 'Agent', icon: 'spark', link: { to: '/agent' } },
      {
        key: 'projects',
        label: 'Projects',
        icon: 'folder',
        link: { to: '/projects' },
      },
      {
        key: 'experiments',
        label: 'Experiments',
        icon: 'flask',
        link: { to: '/experiments' },
      },

      {
        key: 'studies',
        label: 'Studies',
        icon: 'book',
        link: { to: '/studies' },
      },
      {
        key: 'requests',
        label: 'Requests',
        icon: 'list',
        link: { to: '/requests' },
      },
      {
        key: 'reports',
        label: 'Reports',
        icon: 'report',
        link: { to: '/reports' },
      },
    ],
  },
  {
    key: 'lab',
    label: t('settings.shell.nav.groups.lab'),
    items: [
      {
        key: 'samples',
        label: 'Samples',
        icon: 'beaker',
        link: { to: '/samples' },
      },
      {
        key: 'materials',
        label: 'Materials',
        icon: 'box',
        link: { to: '/materials' },
      },

      {
        key: 'registry',
        label: 'Registry',
        icon: 'tag',
        link: { to: '/registry' },
      },

      {
        key: 'instruments',
        label: 'Instruments',
        icon: 'plug',
        link: { to: '/instruments' },
      },

      {
        key: 'shipments',
        label: 'Shipments',
        icon: 'move',
        link: { to: '/shipments' },
      },

      {
        key: 'plates',
        label: 'Plates',
        icon: 'layoutGrid',
        link: { to: '/plates' },
      },

      {
        key: 'incidents',
        label: 'Incidents',
        icon: 'warn',
        link: { to: '/incidents' },
      },
    ],
  },
  {
    key: 'data',
    label: t('settings.shell.nav.groups.data'),
    items: [
      {
        key: 'datasets',
        label: 'Datasets',
        icon: 'table',
        link: { to: '/datasets' },
      },
      {
        key: 'analysis',
        label: 'Analysis',
        icon: 'chart',
        link: { to: '/analysis' },
      },
      {
        key: 'pipelines',
        label: 'Pipelines',
        icon: 'pipeline',
        link: { to: '/pipelines' },
      },
    ],
  },
  {
    key: 'methods',
    label: t('settings.shell.nav.groups.methods'),
    items: [
      {
        key: 'protocols',
        label: 'Protocols',
        icon: 'protocol',
        link: { to: '/protocols' },
      },
      {
        key: 'templates',
        label: 'Templates',
        icon: 'template',
        link: { to: '/templates' },
      },
    ],
  },
]

export const recordNav: NavItem[] = navGroups.flatMap((g) => g.items)

export const alwaysShownPages: ReadonlySet<string> = new Set([
  'projects',
  'experiments',
])

export function canHideNavPage(key: string): boolean {
  return recordNav.some((i) => i.key === key) && !alwaysShownPages.has(key)
}

export const modelsPlace: NavItem = {
  key: 'models',
  label: 'Models',
  icon: 'schema',
  link: { to: '/models' },
}

export function visibleNavGroups(
  groups: readonly NavGroup[],
  hidden: readonly string[],
): NavGroup[] {
  const off = new Set(hidden.filter(canHideNavPage))

  return groups.flatMap((group) => {
    const items = group.items.filter((item) => !off.has(item.key))

    return items.length > 0 ? [{ ...group, items }] : []
  })
}
