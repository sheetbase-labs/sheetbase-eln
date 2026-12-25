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
  | 'stocktake'
  | 'booking'
  | 'registry'
  | 'analysis'
  | 'importData'
  | 'chat'
  | 'invite'
  | 'setting'
  | 'menu'

/** What the shared record page at `/records/<id>` is showing. */
export interface OpenRecord {
  kind: string
  /** Which list its model belongs to, for the kinds a lab makes itself. */
  list?: 'registry' | 'incident'
}

export interface PrimaryCreate {
  kind: PrimaryKind
  label: string
  icon: IconName

  to: string
  search?: object

  /**
   * Whether the button is the one blue action on screen. It is not where the
   * page has a forward action of its own (a record, a form) or no creating
   * to offer (the inbox, settings): there it stays neutral, so the page's own
   * action is the only blue thing.
   */
  emphasis: 'primary' | 'quiet'

  /** The page is the create flow itself, so the button has nothing to add. */
  hidden?: boolean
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
  ['stocktake', 'stocktake'],
  ['schedule', 'booking'],
  ['registry', 'registry'],
  ['analysis', 'analysis'],
  ['datasets', 'importData'],
])

const RECORD_KIND = new Map<string, PrimaryKind>([
  ['experiment', 'experiment'],
  ['study', 'study'],
])

/**
 * `settingsAdd` is what the open settings page adds, in its own words.
 *
 * `record` is the record open at `/records/<id>`: the shared record page
 * carries no kind in its address, so the shell reads it and passes it in.
 *
 * A page with nothing of its own to create gets `menu`: a plain New that opens
 * the full list, instead of an experiment nobody asked for.
 */
export function primaryCreate(
  pathname: string,
  record?: OpenRecord | null,
  settingsAdd?: string,
): PrimaryCreate {
  const [segment, id, inner] = pathname.split('/').filter(Boolean)
  const search = createMenuSearch(pathname)

  if (segment === 'agent')
    return withEmphasis(describe('chat', search), 'primary')

  if (segment === 'settings' && id === 'workspace' && inner === 'members')
    return withEmphasis(describe('invite', search), 'primary')

  if (segment === 'settings' && settingsAdd)
    return {
      kind: 'setting',
      label: settingsAdd,
      icon: 'plus',
      to: pathname,
      emphasis: 'primary',
    }

  // A record of a model (an antibody, a construct...) is not the model
  // screen: "+" there registers another record of the same model.
  if (segment === 'models' && id && inner === 'records') {
    return withEmphasis(
      { ...describe('registry', search), to: `/models/${id}/records/new` },
      'quiet',
    )
  }

  if (segment === 'records' && id && record?.list) {
    return withEmphasis(
      {
        ...describe(record.list, search),
        to: `/models/${record.kind}/records/new`,
      },
      'quiet',
    )
  }

  if (segment === 'records' && id) {
    return withEmphasis(
      describe(RECORD_KIND.get(record?.kind ?? '') ?? 'menu', search),
      'quiet',
    )
  }

  // Import is itself the create flow: a button that opens it again is noise.
  if (segment === 'import')
    return {
      ...withEmphasis(describe('importData', search), 'quiet'),
      hidden: true,
    }

  const isList = !id || id === 'new'
  let kind = segment ? (SEGMENT_KIND.get(segment) ?? 'menu') : 'experiment'

  if (segment === 'projects' && isList) kind = 'project'

  // Only a list, or Home, is a place to create from. A record or a form has
  // its own forward action, and a page that is not a list (the inbox, search,
  // settings) has nothing of its own to create.
  const offersCreate =
    !segment || segment === 'projects' || (SEGMENT_KIND.has(segment) && !id)

  return withEmphasis(
    describe(kind, search),
    offersCreate ? 'primary' : 'quiet',
  )
}

function withEmphasis(
  primary: Omit<PrimaryCreate, 'emphasis'>,
  emphasis: PrimaryCreate['emphasis'],
): PrimaryCreate {
  return { ...primary, emphasis }
}

function describe(
  kind: PrimaryKind,
  search: ReturnType<typeof createMenuSearch>,
): Omit<PrimaryCreate, 'emphasis'> {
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
        icon: 'beaker',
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
    case 'stocktake':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.stocktake'),
        icon: 'check',
        to: '/stocktake',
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
        icon: 'beaker',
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
    case 'chat':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.chat'),
        icon: 'squarePen',
        to: '/agent',
      }
    case 'setting':
    case 'menu':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.menu'),
        icon: 'plus',
        to: '/',
      }
    case 'invite':
      return {
        kind,
        label: t('settings.shell.appShell.newHere.invite'),
        icon: 'user',
        to: '/settings/workspace/members',
      }
  }
}
