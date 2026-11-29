/**
 * The record shell's header facts and tabs, kept out of the component file so
 * the page module exports components only.
 */
import type { RecordFact } from '#/components/record-page/record-page'
import type { TabsProps } from '#/components/ui/tabs'
import { formatDate } from '#/lib/format-date'
import { withHeaderFacts } from '#/lib/model-header-fields'
import type { NotebookRecord } from '#/lib/notebook-data'
import { t } from '#/copy'

export type RecordShellTab =
  | 'details'
  | 'notebook'
  | 'links'
  | 'sequences'
  | 'revisions'
  | 'signatures'
  | 'history'

/**
 * The fields the record's model chooses for the header come first; project,
 * owner and last change fill the room that is left. The model's name is the
 * breadcrumb, so it is not a fact.
 */
export function recordShellFacts({
  record,
  projectTitle,
  ownerName,
  modelFacts = [],
}: {
  record: NotebookRecord
  projectTitle: string | null
  ownerName: string
  modelFacts?: readonly RecordFact[]
}): RecordFact[] {
  const facts: RecordFact[] = []

  if (projectTitle) {
    facts.push({
      label: t('notebook.recordPage.projectFact'),
      value: projectTitle,
    })
  }

  facts.push(
    { label: t('notebook.recordPage.ownerFact'), value: ownerName },
    {
      label: t('notebook.recordPage.updatedFact'),
      value: formatDate(record.updatedAt, { year: false }),
    },
  )

  return withHeaderFacts(modelFacts, facts)
}

/** Details first, the notebook beside it, History at the far end. */
export function recordShellTabs({
  tab,
  onTab,
  links,
  sequences,
  revisions,
  signatures,
}: {
  tab: RecordShellTab
  onTab: (tab: RecordShellTab) => void
  links: number
  sequences: number
  revisions: number
  signatures: number
}): TabsProps {
  return {
    mode: 'state',
    label: t('notebook.recordPage.sections'),
    value: tab,
    // SAFETY: the strip only offers the keys listed below, all RecordShellTab values.
    onValueChange: (key) => onTab(key as RecordShellTab),
    items: [
      { key: 'details', label: t('notebook.recordPage.detailsTab') },
      { key: 'notebook', label: t('notebook.recordPage.notebookTab') },
      // A record shows the sections it uses: Links, Sequences, Revisions and
      // Signatures appear once it has any (or while the reader is on one).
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
