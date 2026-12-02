import { t } from '#/copy'
import type { IconName } from '#/components/icons/icon-map'

import { createMenuSearch } from './create-context'

/** What the top bar's New button makes first, named by the page being read. */
export type PrimaryKind =
  | 'experiment'
  | 'project'
  | 'sample'
  | 'materialLot'
  | 'instrument'
  | 'template'
  | 'protocol'
  | 'pipeline'
  | 'model'
  | 'report'
  | 'plate'
  | 'shipment'
  | 'request'
  | 'incident'
  | 'registry'
  | 'analysis'
  | 'importData'

export interface PrimaryCreate {
  kind: PrimaryKind
  label: string
  icon: IconName
  /** Where it goes when no open page offers to make the item in place. */
  to: string
  search?: object
}

/** The first path segment of a list or record page, to the kind it creates. */
const SEGMENT_KIND = new Map<string, PrimaryKind>([
  ['projects', 'experiment'],
  ['experiments', 'experiment'],
  ['samples', 'sample'],
  ['materials', 'materialLot'],
  ['instruments', 'instrument'],
  ['templates', 'template'],
  ['protocols', 'protocol'],
  ['pipelines', 'pipeline'],
  ['models', 'model'],
  ['reports', 'report'],
  ['plates', 'plate'],
  ['shipments', 'shipment'],
  ['requests', 'request'],
  ['incidents', 'incident'],
  ['registry', 'registry'],
  ['analysis', 'analysis'],
  ['datasets', 'importData'],
])

/**
 * The New button's primary action for the page open behind it: on a list, a new
 * item of that kind; on a project, a new experiment in it; on a record, the
 * item that belongs beside it. Anywhere else, a new experiment.
 */
export function primaryCreate(pathname: string): PrimaryCreate {
  const [segment, id] = pathname.split('/').filter(Boolean)
  const search = createMenuSearch(pathname)
  const isList = !id || id === 'new'
  let kind = SEGMENT_KIND.get(segment) ?? 'experiment'

  // A project list makes projects; inside one, experiments.
  if (segment === 'projects' && isList) kind = 'project'

  return describe(kind, search)
}

function describe(
  kind: PrimaryKind,
  search: ReturnType<typeof createMenuSearch>,
): PrimaryCreate {
  switch (kind) {
    case 'experiment':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.experiment'),
        icon: 'flask',
        to: '/experiments/new',
        search: search.experiment,
      }
    case 'project':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.project'),
        icon: 'folder',
        to: '/projects',
        search: { new: true },
      }
    case 'sample':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.sample'),
        icon: 'tube',
        to: '/samples',
        search: search.sample,
      }
    case 'materialLot':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.materialLot'),
        icon: 'box',
        to: '/materials',
        search: { new: true },
      }
    case 'instrument':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.instrument'),
        icon: 'plug',
        to: '/instruments',
        search: { new: true },
      }
    case 'template':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.template'),
        icon: 'template',
        to: '/templates',
        search: { new: true },
      }
    case 'protocol':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.protocol'),
        icon: 'protocol',
        to: '/protocols',
        search: { new: true },
      }
    case 'pipeline':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.pipeline'),
        icon: 'pipeline',
        to: '/pipelines',
        search: { new: true },
      }
    case 'model':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.model'),
        icon: 'schema',
        to: '/models',
        search: { create: true },
      }
    case 'report':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.report'),
        icon: 'report',
        to: '/reports',
        search: { new: true },
      }
    case 'plate':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.plate'),
        icon: 'table',
        to: '/plates',
        search: { new: true },
      }
    case 'shipment':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.shipment'),
        icon: 'box',
        to: '/shipments',
      }
    case 'request':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.request'),
        icon: 'inbox',
        to: '/requests',
      }
    case 'incident':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.incident'),
        icon: 'warn',
        to: '/incidents',
      }
    case 'registry':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.registry'),
        icon: 'tube',
        to: '/registry',
      }
    case 'analysis':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.analysis'),
        icon: 'chart',
        to: '/analysis/new',
        search: { mode: 'chart' },
      }
    case 'importData':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.importData'),
        icon: 'upload',
        to: '/import',
        search: search.import,
      }
  }
}
