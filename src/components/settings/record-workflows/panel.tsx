/**
 * Settings → Workflows: which kinds of record follow which workflow, and the
 * editor for the one picked. Only roles with the Workflows area reach it (the
 * settings shell hides it from the rest, and the database refuses them too).
 */
import { useQuery } from '@tanstack/react-query'

import { SettingsBody } from '#/components/settings/settings-page'
import { Notice } from '#/components/ui/alert'
import { Section } from '#/components/ui/layout'
import { Skeleton } from '#/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { t } from '#/copy'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  OVERVIEW_ALL,
  fetchRecordWorkflow,
  fetchWorkflowOverview,
  recordWorkflowKeys,
  workflowKeys,
} from '#/lib/record-workflows'
import type { RecordWorkflow, WorkflowOverview } from '#/lib/record-workflows'
import { WorkflowEditor, useStatusCounts } from './editor'

const client = notebookDataClient

const followsLabel = (source: 'kind' | 'workspace' | 'built_in') =>
  t(`features.recordWorkflows.page.follows.${source}`)

export function RecordWorkflowsPanel({
  workspaceId,
  role,
  selected,
  onSelect,
}: {
  workspaceId: string
  role: string | null | undefined
  /** A record kind, or `default` for the workspace default. */
  selected: string
  onSelect: (kind: string) => void
}) {
  const overview = useQuery({
    queryKey: workflowKeys.overview,
    queryFn: () => fetchWorkflowOverview(client),
    enabled: Boolean(workspaceId),
  })

  if (overview.isLoading) {
    return (
      <SettingsBody>
        <Skeleton className="h-40 w-full" />
      </SettingsBody>
    )
  }

  if (overview.error || !overview.data) {
    return (
      <SettingsBody>
        <Notice tone="bad">
          {t('features.recordWorkflows.page.loadError')}
        </Notice>
      </SettingsBody>
    )
  }

  const data = overview.data
  const kinds = data.kinds
  const isDefault = selected === OVERVIEW_ALL
  const current = isDefault ? null : kinds.find((k) => k.kind === selected)
  const kind = isDefault ? null : (current?.kind ?? kinds.at(0)?.kind ?? null)

  return (
    <SettingsBody>
      <Section
        title={t('features.recordWorkflows.page.appliesTitle')}
        description={t('features.recordWorkflows.page.appliesHint')}
        wide
      >
        <KindsTable
          data={data}
          selected={isDefault ? OVERVIEW_ALL : (kind ?? '')}
          onSelect={onSelect}
        />
      </Section>
      <SelectedWorkflow
        key={kind ?? OVERVIEW_ALL}
        data={data}
        kind={kind}
        kindLabel={
          kind
            ? (kinds.find((k) => k.kind === kind)?.label ?? kind)
            : t('features.recordWorkflows.page.workspaceDefault')
        }
        role={role}
      />
    </SettingsBody>
  )
}

function KindsTable({
  data,
  selected,
  onSelect,
}: {
  data: WorkflowOverview
  selected: string
  onSelect: (kind: string) => void
}) {
  const noCount: number | null = null

  const rows = [
    {
      key: OVERVIEW_ALL,
      label: t('features.recordWorkflows.page.workspaceDefault'),
      follows: data.default
        ? t(`features.recordWorkflows.page.presets.${data.default.preset}`)
        : t('features.recordWorkflows.page.follows.none'),
      statuses: data.default?.statuses.length ?? null,
      records: noCount,
    },
    ...data.kinds.map((k) => ({
      key: k.kind,
      label: k.label,
      follows: followsLabel(k.source),
      statuses: k.statusCount,
      records: k.records,
    })),
  ]

  return (
    <TableBox>
      <Table caption={t('features.recordWorkflows.page.tableLabel')}>
        <TableHeader>
          <TableRow>
            <TableHead>
              {t('features.recordWorkflows.page.columns.kind')}
            </TableHead>
            <TableHead>
              {t('features.recordWorkflows.page.columns.follows')}
            </TableHead>
            <TableHead align="right">
              {t('features.recordWorkflows.page.columns.statuses')}
            </TableHead>
            <TableHead align="right">
              {t('features.recordWorkflows.page.columns.records')}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={row.key}
              selected={row.key === selected}
              className="cursor-pointer"
              onClick={() => onSelect(row.key)}
            >
              <TableCell className="font-medium">
                <button
                  type="button"
                  className="cursor-pointer bg-transparent p-0 text-left font-medium text-fg"
                  aria-current={row.key === selected ? 'true' : undefined}
                  onClick={(event) => {
                    event.stopPropagation()
                    onSelect(row.key)
                  }}
                >
                  {row.label}
                </button>
              </TableCell>
              <TableCell className="text-fg-muted">{row.follows}</TableCell>
              <TableCell align="right" className="num">
                {row.statuses ?? ''}
              </TableCell>
              <TableCell align="right" className="num">
                {row.records ?? ''}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableBox>
  )
}

function SelectedWorkflow({
  data,
  kind,
  kindLabel,
  role,
}: {
  data: WorkflowOverview
  kind: string | null
  kindLabel: string
  role: string | null | undefined
}) {
  const own = useQuery({
    queryKey: kind
      ? recordWorkflowKeys.kind(kind)
      : ['record-workflows', 'none'],
    queryFn: () => (kind ? fetchRecordWorkflow(client, kind) : null),
    enabled: kind !== null,
  })

  const counts = useStatusCounts(kind, true)

  if (kind !== null && own.isLoading) {
    return <Skeleton className="h-40 w-full" />
  }

  if (kind !== null && (own.error || !own.data)) {
    return (
      <Notice tone="bad">{t('features.recordWorkflows.page.loadError')}</Notice>
    )
  }

  const workflow: RecordWorkflow | null = kind
    ? (own.data ?? null)
    : data.default
      ? { ...data.default, kind: '', canManage: data.canManage }
      : null

  return (
    <WorkflowEditor
      // A fresh editor when the workflow behind it changes owner.
      key={`${kind ?? OVERVIEW_ALL}:${workflow?.source ?? 'none'}`}
      kind={kind}
      kindLabel={kindLabel}
      workflow={workflow}
      counts={counts}
      canManage={data.canManage}
      canAdmin={role === 'owner' || role === 'admin'}
      regulatedLab={data.regulatedLab}
      inheritsDefault={kind !== null && workflow?.source !== 'kind'}
      hasDefault={data.default !== null}
    />
  )
}
