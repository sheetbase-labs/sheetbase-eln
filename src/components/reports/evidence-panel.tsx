import { useDeferredValue, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'

import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '#/components/ui/collapsible'
import { IconButton } from '#/components/ui/icon-button'
import { Input } from '#/components/ui/input'
import { Skeleton } from '#/components/ui/skeleton'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  EVIDENCE_LIMIT,
  fetchProjectEvidence,
  isResultBlock,
  resultKey,
} from '#/lib/report-evidence'
import type { EvidenceItem, EvidenceRecord } from '#/lib/report-evidence'
import { sectionName } from '#/lib/report-words'
import { reportKeys } from '#/lib/reports'
import type { ReportSection } from '#/lib/reports'
import { t } from '#/copy'

import type { ReportEdits } from './use-report-edits'

const ICON = new Map<string, IconName>([
  ['sheet', 'table'],
  ['table', 'table'],
  ['metric', 'sigma'],
  ['conclusion', 'checkCircle'],
  ['chart', 'chart'],
  ['analysis', 'chart'],
  ['file', 'file'],
])

/** Whether a result belongs in the list, for what the person typed. */
function shown(record: EvidenceRecord, item: EvidenceItem, q: string): boolean {
  if (!isResultBlock(item.type)) return false

  const words = `${record.identifier} ${record.title} ${item.label} ${item.detail}`

  return words.toLowerCase().includes(q)
}

/** The project's submitted results, each one click from the report. */
export function EvidencePanel({
  projectId,
  sections,
  edits,
}: {
  projectId: string | null
  sections: readonly ReportSection[]
  edits: Pick<
    ReportEdits,
    'addResult' | 'addingResults' | 'insertAt' | 'setInsertAt'
  >
}) {
  const [typed, setTyped] = useState('')
  const q = useDeferredValue(typed.trim().toLowerCase())

  const recent = useQuery({
    queryKey: reportKeys.evidence(projectId),
    queryFn: () => fetchProjectEvidence(notebookDataClient, projectId),
    staleTime: 30_000,
  })

  const capped = recent.data?.length === EVIDENCE_LIMIT

  // Everything is at hand until a project has more than one page of it.
  const found = useQuery({
    queryKey: [...reportKeys.evidence(projectId), 'search', q],
    enabled: capped && q !== '',
    placeholderData: keepPreviousData,
    queryFn: () => fetchProjectEvidence(notebookDataClient, projectId, q),
  })

  const known = new Map(
    [...(recent.data ?? []), ...(q ? (found.data ?? []) : [])].map((record) => [
      record.id,
      record,
    ]),
  )

  const records = [...known.values()].flatMap((record) => {
    const items = record.items.filter((item) => shown(record, item, q))

    return items.length > 0 ? [{ ...record, items }] : []
  })

  const used = new Set([
    ...edits.addingResults,
    ...sections.flatMap(({ sourceRef: { recordId, blockId } }) =>
      recordId && blockId ? resultKey(recordId, blockId) : [],
    ),
  ])

  const quoted = new Set(sections.map((section) => section.sourceRef.recordId))

  return (
    <div className="flex flex-col gap-3">
      <InsertionPoint sections={sections} edits={edits} />
      <Input
        type="search"
        aria-label={t('projects.reports.results.search')}
        placeholder={t('projects.reports.results.search')}
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      {recent.isPending ? <Skeleton className="h-40" /> : null}
      {recent.isError ? (
        <Notice tone="bad" title={t('projects.reports.results.failed')} />
      ) : null}
      {recent.isSuccess && records.length === 0 && !found.isFetching ? (
        <p className="m-0 text-label text-fg-muted">
          {q
            ? t('projects.reports.results.noneMatch', { q: typed.trim() })
            : t('projects.reports.results.empty')}
        </p>
      ) : null}
      <div className="flex flex-col">
        {records.map((record, index) => (
          <RecordResults
            key={record.id}
            record={record}
            used={used}
            open={q !== '' || quoted.has(record.id) || index === 0}
            onAdd={edits.addResult}
          />
        ))}
      </div>
      {capped && !q ? (
        <p className="m-0 text-label text-fg-muted">
          {t('projects.reports.results.recent', { n: EVIDENCE_LIMIT })}
        </p>
      ) : null}
    </div>
  )
}

/** Says where a result goes when that is not the end of the report. */
function InsertionPoint({
  sections,
  edits,
}: {
  sections: readonly ReportSection[]
  edits: Pick<ReportEdits, 'insertAt' | 'setInsertAt'>
}) {
  // The first thing after it that has words to go by; an empty line has none.
  const next =
    edits.insertAt === null
      ? undefined
      : sections.slice(edits.insertAt).find(sectionName)

  if (!next) return null

  return (
    <p className="m-0 flex flex-col items-start text-label text-fg">
      {t('projects.reports.results.addingHere', { title: sectionName(next) })}
      <Button
        variant="quiet"
        size="sm"
        className="-ml-2"
        onClick={() => edits.setInsertAt(null)}
      >
        {t('projects.reports.results.addAtEnd')}
      </Button>
    </p>
  )
}

function RecordResults({
  record,
  used,
  open,
  onAdd,
}: {
  record: EvidenceRecord
  used: ReadonlySet<string>
  open: boolean
  onAdd: (record: EvidenceRecord, item: EvidenceItem) => void
}) {
  // Opens by itself for a search or once quoted; the person's own choice wins.
  const [chosen, setChosen] = useState<boolean | null>(null)

  return (
    <Collapsible
      open={chosen ?? open}
      onOpenChange={setChosen}
      className="border-b border-border-subtle py-1.5"
    >
      <CollapsibleTrigger className="w-full min-w-0 text-left">
        <span className="flex min-w-0 items-baseline gap-2 text-label">
          <span className="shrink-0 font-mono text-fg-muted">
            {record.identifier}
          </span>
          <span className="truncate font-medium text-fg">{record.title}</span>
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <ul className="m-0 flex list-none flex-col p-0 pt-1">
          {record.items.map((item) => (
            <ResultItem
              key={item.blockId}
              item={item}
              used={used.has(resultKey(record.id, item.blockId))}
              onAdd={() => onAdd(record, item)}
            />
          ))}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  )
}

function ResultItem({
  item,
  used,
  onAdd,
}: {
  item: EvidenceItem
  used: boolean
  onAdd: () => void
}) {
  return (
    <li className="flex items-center gap-2 rounded-md py-1 pl-1 hover:bg-surface-hover">
      <Icon
        name={ICON.get(item.type) ?? 'file'}
        size={14}
        className="shrink-0 text-fg-muted"
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-label text-fg" title={item.label}>
          {item.label}
        </span>
        <span
          className="truncate text-caption text-fg-muted"
          title={item.detail}
        >
          {item.detail}
        </span>
      </span>
      {used ? (
        <span className="mr-2 inline-flex shrink-0 text-fg-muted">
          <Icon name="check" size={14} />
          <span className="sr-only">{t('projects.reports.results.added')}</span>
        </span>
      ) : (
        <IconButton
          variant="quiet"
          icon="plus"
          label={t('projects.reports.results.add', { label: item.label })}
          onClick={onAdd}
        />
      )}
    </li>
  )
}
