import { t } from '#/copy'
import type { IconName } from '#/components/icons/icon-map'

import { createMenuSearch } from './create-context'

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
  | 'study'
  | 'booking'
  | 'registry'
  | 'analysis'
  | 'importData'

export interface PrimaryCreate {
  kind: PrimaryKind
  label: string
  icon: IconName

  to: string
  search?: object
}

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
  ['studies', 'study'],
  ['schedule', 'booking'],
  ['registry', 'registry'],
  ['analysis', 'analysis'],
  ['datasets', 'importData'],
])

/**
 * `registryKind` is the model key of the record open at `/records/<id>` when
 * that model is a registry: the shared record page carries no model in its
 * address, so the shell reads it from the record and passes it in.
 */
export function primaryCreate(
  pathname: string,
  registryKind?: string | null,
): PrimaryCreate {
  const [segment, id, inner] = pathname.split('/').filter(Boolean)
  const search = createMenuSearch(pathname)

  // A record of a model (an antibody, a construct...) is not the model
  // screen: "+" there registers another record of the same model.
  if (segment === 'models' && id && inner === 'records') {
    return {
      ...describe('registry', search),
      to: `/models/${id}/records/new`,
    }
  }

  if (segment === 'records' && id && registryKind) {
    return {
      ...describe('registry', search),
      to: `/models/${registryKind}/records/new`,
    }
  }

  const isList = !id || id === 'new'
  let kind = SEGMENT_KIND.get(segment) ?? 'experiment'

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
        search: { new: true },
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
    case 'study':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.study'),
        icon: 'flask',
        to: '/studies',
      }
    case 'booking':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.booking'),
        icon: 'calendar',
        to: '/schedule',
        search: { new: true },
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
