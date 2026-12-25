import { useMemo, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { useRowFilter } from '#/components/inventory/row-filter'
import {
  ListHeader,
  ListToolbar,
  ReadOnlyNote,
} from '#/components/inventory/list'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import type { ListArrange } from '#/components/inventory/list-arrange'
import { useListArrange } from '#/components/inventory/list-arrange'
import {
  ownerColumn,
  readableStatus,
  statusColumn,
  updatedColumn,
  useOwnerNames,
} from '#/components/inventory/list-columns'
import { pickerStatus } from '#/components/record-picker/record-picker-data'
import { usePageCreate } from '#/components/shell/page-create'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { ObjectLink } from '#/components/ui/object-link'
import { Tabs } from '#/components/ui/tabs'
import { t } from '#/copy'

import { NewStudyDialog } from './new-study-dialog'
import { fetchStudies, studyKeys, studyWindow } from './study-data'
import type { Study } from './study-data'

function studyMatches(study: Study, needle: string): boolean {
  return needle === '' || searchText(study).indexOf(needle) !== -1
}

function searchText(study: Study): string {
  return [study.identifier, study.title, study.description]
    .join(' ')
    .toLowerCase()
}

function useStudyColumns() {
  const owners = useOwnerNames()

  return useMemo<RegistryColumn<Study>[]>(
    () => [
      {
        id: 'number',
        header: t('studies.columns.id'),
        size: 110,
        accessorFn: (study) => study.identifier,
        cell: ({ row }) => (
          <ObjectLink
            kind="record"
            id={row.original.id}
            identifier={row.original.identifier}
            className="text-fg-muted"
          />
        ),
      },
      {
        id: 'title',
        header: t('studies.columns.title'),
        size: 280,
        accessorFn: (study) => study.title,
        cell: ({ row }) => (
          <Link
            to="/records/$recordId"
            params={{ recordId: row.original.id }}
            className="truncate text-fg hover:underline"
            onClick={(event) => event.stopPropagation()}
          >
            {row.original.title}
          </Link>
        ),
      },
      {
        id: 'description',
        header: t('common.description.label'),
        size: 260,
        accessorFn: (study) => study.description,
        cell: ({ row }) => (
          <span className="truncate text-fg-muted">
            {row.original.description}
          </span>
        ),
      },
      {
        id: 'window',
        header: t('studies.columns.window'),
        size: 200,
        accessorFn: studyWindow,
        cell: ({ row }) => (
          <span className="truncate text-fg-muted">
            {studyWindow(row.original)}
          </span>
        ),
      },
      {
        id: 'plan',
        header: t('studies.columns.plan'),
        size: 80,
        accessorFn: (study) => study.planVersion,
        cell: ({ row }) => (
          <span className="text-fg-muted">
            {t('studies.planVersion', { version: row.original.planVersion })}
          </span>
        ),
      },
      statusColumn((study) => ({
        label: readableStatus(study.status),
        tone: study.archivedAt ? 'stored' : pickerStatus(study.status).tone,
      })),
      ownerColumn((study) => study.createdByUserId, owners),
      updatedColumn((study) => study.updatedAt),
    ],
    [owners],
  )
}

function StudyListBody({
  failure,
  onRetry,
  busy,
  visible,
  total,
  grid,
  columns,
  onOpen,
  action,
}: {
  failure: Error | null | undefined
  onRetry: () => void
  busy: boolean
  visible: Study[]
  total: number
  grid: ListArrange<Study>['grid']
  columns: RegistryColumn<Study>[]
  onOpen: (study: Study) => void
  action: React.ReactNode
}) {
  if (failure) {
    return (
      <ListLoadError
        list={t('common.lists.studies')}
        error={failure}
        onRetry={onRetry}
      />
    )
  }

  if (busy || visible.length > 0) {
    return (
      <RegistryGrid
        label={t('studies.tableLabel')}
        {...grid}
        phoneRows
        columns={columns}
        getRowId={(study) => study.id}
        onRowClick={onOpen}
        isLoading={busy}
      />
    )
  }

  return (
    <div role="status" className="flex justify-center px-6">
      <EmptyState
        icon="flask"
        title={
          total === 0 ? t('studies.empty.none') : t('studies.empty.filtered')
        }
        description={total === 0 ? t('studies.empty.noneBody') : undefined}
        action={total === 0 ? action : undefined}
      />
    </div>
  )
}

export function StudyList({
  canWrite,
  workspaceId,
}: {
  canWrite: boolean
  workspaceId: string
}) {
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [tab, setTab] = useState<'active' | 'archived'>('active')
  const [creating, setCreating] = useState(false)

  const studies = useQuery({
    queryKey: studyKeys.list,
    queryFn: fetchStudies,
    staleTime: 10_000,
  })

  const all = useMemo(() => studies.data ?? [], [studies.data])
  const needle = q.trim().toLowerCase()

  const archivedCount = all.filter((s) => s.archivedAt).length

  const matching = useMemo(
    () =>
      all.filter(
        (s) =>
          Boolean(s.archivedAt) === (tab === 'archived') &&
          studyMatches(s, needle),
      ),
    [all, needle, tab],
  )

  const { filter, rows: visible } = useRowFilter(matching)
  const columns = useStudyColumns()

  const arrange = useListArrange({ rows: visible, columns })

  usePageCreate('study', canWrite ? () => setCreating(true) : null)

  const open = (study: Study) =>
    void navigate({ to: '/records/$recordId', params: { recordId: study.id } })

  const busy = studies.isPending

  const newButton = canWrite ? (
    <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
      {t('studies.new')}
    </Button>
  ) : undefined

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListHeader
        title={t('studies.title')}
        tabs={
          <Tabs
            mode="state"
            variant="strip"
            label={t('studies.title')}
            value={tab}
            onValueChange={(value) =>
              setTab(value === 'archived' ? 'archived' : 'active')
            }
            items={[
              {
                key: 'active',
                label: t('studies.tabs.active'),
                count: studies.isPending
                  ? undefined
                  : all.length - archivedCount,
              },
              {
                key: 'archived',
                label: t('studies.tabs.archived'),
                count: studies.isPending ? undefined : archivedCount,
              },
            ]}
          />
        }
      />
      <ListToolbar
        q={q}
        onSearch={setQ}
        placeholder={t('studies.searchPlaceholder')}
        label={t('studies.searchPlaceholder')}
        filter={filter}
        arrange={arrange}
      />
      <div className="min-h-0 flex-1 overflow-auto max-md:pb-20">
        <StudyListBody
          failure={studies.error}
          onRetry={() => void studies.refetch()}
          busy={busy}
          visible={visible}
          total={all.length}
          grid={arrange.grid}
          columns={columns}
          onOpen={open}
          action={newButton}
        />
        {!canWrite && !busy ? (
          <div className="px-6 pb-4">
            <ReadOnlyNote>{t('studies.readOnly')}</ReadOnlyNote>
          </div>
        ) : null}
      </div>
      <NewStudyDialog
        open={creating}
        onOpenChange={setCreating}
        workspaceId={workspaceId}
      />
    </div>
  )
}
