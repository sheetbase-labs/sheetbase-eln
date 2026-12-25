import type { Crumb } from '#/components/ui/breadcrumb'
import type { RecordFact } from '#/components/record-page/record-page'
import type { TabsProps } from '#/components/ui/tabs'
import type { NavItem } from '#/components/shell/nav'
import { formatDate } from '#/lib/format-date'
import { withHeaderFacts } from '#/lib/model-header-fields'
import type { NotebookRecord } from '#/lib/notebook-data'
import { t } from '#/copy'

export type RecordShellTab =
  | 'details'
  | 'milestones'
  | 'results'
  | 'notebook'
  | 'links'
  | 'sequences'
  | 'revisions'
  | 'signatures'
  | 'history'

/** A record leads back to the list the sidebar has for it, or to its model's own. */
export function recordShellTrail(
  record: NotebookRecord,
  modelName: string,
  home: Pick<NavItem, 'label' | 'link'> | null,
): Crumb[] {
  return [
    home
      ? { label: home.label, link: home.link }
      : {
          label: modelName,
          link: {
            to: '/models/$modelId/records',
            params: { modelId: record.kind },
          },
        },
    { label: record.identifier, mono: true },
  ]
}

export function recordShellFacts({
  record,
  projectTitle,
  ownerName,
  modelFacts = [],
  isRequest = false,
  registryName = null,
}: {
  record: NotebookRecord
  projectTitle: string | null
  ownerName: string
  modelFacts?: readonly RecordFact[]

  /** A request's owner is whoever asked for it. */
  isRequest?: boolean

  /** Which registry an entry is in, as the breadcrumb only says Registry. */
  registryName?: string | null
}): RecordFact[] {
  const facts: RecordFact[] = []

  if (registryName) {
    facts.push({
      label: t('library.models.recordModelRecord.type'),
      value: registryName,
    })
  }

  if (projectTitle) {
    facts.push({
      label: t('notebook.recordPage.projectFact'),
      value: projectTitle,
    })
  }

  facts.push(
    {
      label: isRequest
        ? t('requests.columns.asker')
        : t('notebook.recordPage.ownerFact'),
      value: ownerName,
    },
    {
      label: t('notebook.recordPage.updatedFact'),
      value: formatDate(record.updatedAt, { year: false }),
    },
  )

  return withHeaderFacts(modelFacts, facts)
}

export function recordShellTabs({
  tab,
  onTab,
  links,
  sequences,
  revisions,
  signatures,
  study,
}: {
  tab: RecordShellTab
  onTab: (tab: RecordShellTab) => void
  links: number
  sequences: number
  revisions: number
  signatures: number
  /** Set on a study: it also has its own milestones and its experiments' results. */
  study?: { milestones: number; results: number }
}): TabsProps {
  return {
    mode: 'state',
    label: t('notebook.recordPage.sections'),
    value: tab,
    // SAFETY: the strip only offers the keys listed below, all RecordShellTab values.
    onValueChange: (key) => onTab(key as RecordShellTab),
    items: [
      { key: 'details', label: t('notebook.recordPage.detailsTab') },
      ...(study
        ? [
            {
              key: 'milestones',
              label: t('studies.tabs.milestones'),
              count: study.milestones,
            },
            {
              key: 'results',
              label: t('studies.tabs.results'),
              count: study.results,
            },
          ]
        : []),
      { key: 'notebook', label: t('notebook.recordPage.notebookTab') },

      ...(
        [
          {
            key: 'links',
            label: t('notebook.notebookPage.linksLabel'),
            count: links,
          },
          {
            key: 'sequences',
            label: t('sequences.title'),
            count: sequences,
          },
          {
            key: 'revisions',
            label: t('notebook.notebookPage.revisionsLabel'),
            count: revisions,
          },
          {
            key: 'signatures',
            label: t('notebook.notebookPage.signaturesLabel'),
            count: signatures,
          },
        ] as const
      ).filter((item) => item.count > 0 || item.key === tab),
      { key: 'history', label: t('notebook.recordPage.history'), end: true },
    ],
  }
}
