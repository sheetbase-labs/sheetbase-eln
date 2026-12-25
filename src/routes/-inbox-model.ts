import { z } from 'zod'

import type { Tone } from '#/components/ui/status'
import { t } from '#/copy'
import type {
  WorkItem,
  WorkItemGroups,
  WorkItemKind,
} from '#/lib/work-items/data'
import { itemKey } from '#/lib/work-items/predicate'
import type { InboxTab, WorkItemType } from '#/lib/work-items/predicate'
import { rowKey } from '#/lib/work-items/inbox-rows'
import { collapseRepeats, repeatKey } from '#/lib/work-items/repeats'
import type { InboxEntry } from '#/lib/work-items/repeats'
import { toneOf } from '#/lib/status-tone'

export type InboxType = WorkItemType

export type InboxGroup =
  'reviews' | 'overdue' | 'today' | 'nextSevenDays' | 'later'

export type InboxSection = [InboxGroup | null, WorkItem[], InboxEntry[]]

export const INBOX_TABS = ['needs-action', 'following', 'done-today'] as const

export const INBOX_TYPES = [
  'reviews',
  'data',
  'runs',
  'materials',
  'lab',
  'admin',
  'agents',
  'following',
] as const

const INBOX_TAB_NAMES: readonly string[] = INBOX_TABS

export function isInboxTab(value: string): value is InboxTab {
  return INBOX_TAB_NAMES.includes(value)
}

export const inboxSearchSchema = z.object({
  item: z.string().min(1).optional().catch(undefined),
  tab: z.enum(INBOX_TABS).optional().catch(undefined),
  type: z.enum(INBOX_TYPES).optional().catch(undefined),
})

export type InboxSearch = z.infer<typeof inboxSearchSchema>

export const tabLabels = new Map<InboxTab, string>()

export const tabs: [InboxTab, string][] = [
  ['needs-action', t('projects.inbox.tabs.needsAction')],
  ['following', t('projects.inbox.tabs.following')],
  ['done-today', t('projects.inbox.tabs.doneToday')],
]

for (const [name, label] of tabs) tabLabels.set(name, label)

export const types: [InboxType, string, Tone, WorkItemKind][] = [
  ['reviews', t('projects.inbox.types.reviews'), 'review', 'review_requested'],
  ['data', t('projects.inbox.types.data'), 'bad', 'data_issue'],
  ['runs', t('projects.inbox.types.runs'), 'analysis', 'run_failed'],
  [
    'materials',
    t('projects.inbox.types.materials'),
    'warn',
    'material_expiring',
  ],
  ['lab', t('projects.inbox.types.lab'), 'lab', 'sample_awaiting_release'],
  ['admin', t('projects.inbox.types.admin'), 'stored', 'access_requested'],
  ['agents', t('projects.inbox.types.agents'), 'progress', 'agent_proposal'],
]

export function toneFor(kind: WorkItemKind): Tone {
  if (kind === 'review_requested' || kind === 'witness_requested')
    return 'review'

  if (kind === 'data_issue') return 'bad'

  if (kind === 'run_failed') return 'bad'

  if (kind === 'run_waiting') return toneOf('waiting')

  if (
    kind === 'material_expiring' ||
    kind === 'reorder_requested' ||
    kind === 'reorder_incoming'
  )
    return 'warn'

  if (kind === 'review_returned' || kind === 'approval_unsigned') return 'warn'

  if (
    kind === 'sample_awaiting_release' ||
    kind === 'sample_hold_exceeded' ||
    kind === 'calibration_overdue' ||
    kind === 'qualification_requested' ||
    kind === 'qualification_granted'
  )
    return 'lab'

  if (kind === 'agent_proposal' || kind === 'agent_action_request')
    return 'progress'

  if (kind === 'watcher_finding' || kind === 'qc_violation') return 'warn'

  if (kind === 'witness_signed') return 'review'

  if (kind === 'cell_conflict') return 'warn'

  return 'stored'
}

export function labelFor(kind: WorkItemKind): string {
  switch (kind) {
    case 'calibration_overdue':
      return t('projects.inbox.kinds.calibration_overdue')
    case 'qualification_requested':
      return t('projects.inbox.kinds.qualification_requested')
    case 'qualification_granted':
      return t('projects.inbox.kinds.qualification_granted')
    case 'witness_requested':
      return t('projects.inbox.kinds.witness_requested')
    case 'review_requested':
      return t('projects.inbox.kinds.review_requested')
    case 'data_issue':
      return t('projects.inbox.kinds.data_issue')
    case 'run_failed':
      return t('projects.inbox.kinds.run_failed')
    case 'run_waiting':
      return t('projects.inbox.kinds.run_waiting')
    case 'material_expiring':
      return t('projects.inbox.kinds.material_expiring')
    case 'reorder_requested':
      return t('projects.inbox.kinds.reorder_requested')
    case 'reorder_incoming':
      return t('projects.inbox.kinds.reorder_incoming')
    case 'cell_conflict':
      return t('projects.inbox.kinds.cell_conflict')
    case 'review_returned':
      return t('projects.inbox.kinds.review_returned')
    case 'approval_unsigned':
      return t('projects.inbox.kinds.approval_unsigned')
    case 'witness_signed':
      return t('projects.inbox.kinds.witness_signed')
    case 'access_requested':
      return t('projects.inbox.kinds.access_requested')
    case 'access_decided':
      return t('projects.inbox.kinds.access_decided')
    case 'agent_proposal':
      return t('projects.inbox.kinds.agent_proposal')
    case 'agent_action_request':
      return t('projects.inbox.kinds.agent_action_request')
    case 'watcher_finding':
      return t('projects.inbox.kinds.watcher_finding')
    case 'qc_violation':
      return t('projects.inbox.kinds.qc_violation')
    case 'pipeline_item':
      return t('projects.inbox.kinds.pipeline_item')
    case 'plugin_note':
      return t('projects.inbox.kinds.plugin_note')
    case 'invitation_accepted':
      return t('projects.inbox.kinds.invitation_accepted')
    case 'verification_requested':
      return t('projects.inbox.kinds.verification_requested')
    case 'verification_granted':
      return t('projects.inbox.kinds.verification_granted')
    case 'sample_awaiting_release':
      return t('projects.inbox.kinds.sample_awaiting_release')
    case 'sample_hold_exceeded':
      return t('projects.inbox.kinds.sample_hold_exceeded')
    case 'request_submitted':
      return t('projects.inbox.kinds.request_submitted')
    case 'request_update':
      return t('projects.inbox.kinds.request_update')
    case 'shipment_incoming':
      return t('projects.inbox.kinds.shipment_incoming')
    case 'project_following':
      return t('account.follow.projectKind')
    default:
      return t('projects.inbox.kinds.following')
  }
}

export function rowReason(item: WorkItem): string {
  return item.kind === 'calibration_overdue'
    ? t('projects.inbox.calibrationReason')
    : item.reason
}

export function laterHoldsEveryRow(
  visible: readonly WorkItem[],
  laterKeys: ReadonlySet<WorkItem>,
): boolean {
  return visible.length > 0 && visible.every((item) => laterKeys.has(item))
}

export function visibleInboxRows({
  visible,
  laterExpanded,
  laterKeys,
}: {
  visible: readonly WorkItem[]
  laterExpanded: boolean
  laterKeys: ReadonlySet<WorkItem>
}): WorkItem[] {
  return visible.filter((item) => laterExpanded || !laterKeys.has(item))
}

export function inboxDueSections({
  tab,
  groups,
  visibleKeys,
  laterExpanded,
  shown,
  reviewItems = [],
}: {
  tab: InboxTab
  groups: WorkItemGroups
  visibleKeys: ReadonlySet<string>
  laterExpanded: boolean
  shown: WorkItem[]

  reviewItems?: readonly WorkItem[]
}): [InboxGroup | null, WorkItem[]][] {
  if (tab !== 'needs-action') return [[null, shown]]

  const inView = (item: WorkItem) => visibleKeys.has(itemKey(item))

  return [
    ['reviews', [...reviewItems]],
    ['overdue', groups.overdue.filter(inView)],
    ['today', groups.today.filter(inView)],
    ['nextSevenDays', groups.nextSevenDays.filter(inView)],
    ['later', laterExpanded ? groups.later.filter(inView) : []],
  ]
}

export function inboxSections(
  dueSections: readonly [InboxGroup | null, WorkItem[]][],
  expandedRepeats: ReadonlySet<string>,
): InboxSection[] {
  return dueSections.map(([group, rows]) => [
    group,
    rows,

    group === 'reviews'
      ? rows.map((item) => ({
          item,
          group: repeatKey(item),
          count: 1,
          members: [item],
          repeat: false,
        }))
      : collapseRepeats(rows, expandedRepeats),
  ])
}

export function orderedInboxRows(
  sections: readonly InboxSection[],
): WorkItem[] {
  return sections.flatMap(([, , entries]) => entries.map((entry) => entry.item))
}

export function selectedInboxRow(
  orderedRows: readonly WorkItem[],
  selectedKey: string | null,
): WorkItem | undefined {
  return (
    orderedRows.find((item) => rowKey(item) === selectedKey) ?? orderedRows[0]
  )
}

export interface InboxSelectionCounts {
  selectedCount: number

  selectedSeenKeys: string[]

  markableKeys: string[]
}

export function inboxSelectionCounts({
  visible,
  selection,
  tab,
}: {
  visible: readonly WorkItem[]
  selection: ReadonlySet<string>
  tab: InboxTab
}): InboxSelectionCounts {
  return {
    selectedCount: visible.filter((item) => selection.has(rowKey(item))).length,

    selectedSeenKeys: visible
      .filter((item) => selection.has(rowKey(item)) && tab === 'needs-action')
      .map(itemKey),

    markableKeys: tab === 'needs-action' ? visible.map(itemKey) : [],
  }
}
