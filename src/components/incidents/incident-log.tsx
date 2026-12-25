import { NewRecordDialog } from '#/components/models/record-model-new'
import { usePageCreate } from '#/components/shell/page-create'

import { useRowFilter } from '#/components/inventory/row-filter'
import { useMemo, useState } from 'react'
import { z } from 'zod'
import { Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  ListHeader,
  ListToolbar,
  ReadOnlyNote,
} from '#/components/inventory/list'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { useListArrange } from '#/components/inventory/list-arrange'
import type { ListArrange } from '#/components/inventory/list-arrange'
import {
  ownerColumn,
  readableStatus,
  statusColumn,
  updatedColumn,
  useOwnerNames,
} from '#/components/inventory/list-columns'
import { pickerStatus } from '#/components/record-picker/record-picker-data'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { Field } from '#/components/ui/input'
import { Select } from '#/components/ui/select'
import { Tabs } from '#/components/ui/tabs'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  STARTER_INCIDENT_MODEL,
  createStarterModel,
  fetchIncidentModels,
  fetchIncidents,
  incidentSeverity,
  incidentSummary,
  messageOf,
  qualityKeys,
} from '#/lib/result-quality'
import { ObjectLink } from '#/components/ui/object-link'
import type { IncidentEntry, IncidentModel } from '#/lib/result-quality'

const client = notebookDataClient

const INCIDENT_TABS = ['open', 'closed', 'all'] as const

type IncidentTab = (typeof INCIDENT_TABS)[number]

function isClosed(entry: IncidentEntry): boolean {
  if (entry.archived_at) return true

  if (/approve|sign|clos|archiv/i.test(entry.status)) return true

  return (
    z.string().safeParse(entry.custom_fields?.stage).data?.toLowerCase() ===
    'closed'
  )
}

function entryText(entry: IncidentEntry): string {
  return [entry.identifier, entry.title, incidentSummary(entry)]
    .join(' ')
    .toLowerCase()
}

function entryMatches(entry: IncidentEntry, needle: string): boolean {
  return needle === '' || entryText(entry).indexOf(needle) !== -1
}

export function IncidentLog({
  canWrite,
  canEditModels,
}: {
  canWrite: boolean
  canEditModels: boolean
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [tab, setTab] = useState<IncidentTab>('open')
  const [q, setQ] = useState('')
  const [choosing, setChoosing] = useState(false)
  const [reporting, setReporting] = useState<string | null>(null)

  const models = useQuery({
    queryKey: qualityKeys.incidentModels,
    queryFn: () => fetchIncidentModels(client),
    staleTime: 10_000,
  })

  const logs = useMemo(() => models.data ?? [], [models.data])
  const keys = useMemo(() => logs.map((m) => m.key), [logs])

  const modelByKey = useMemo(
    () => new Map(logs.map((m) => [m.key, m] as const)),
    [logs],
  )

  const entries = useQuery({
    queryKey: qualityKeys.incidents(keys),
    queryFn: () => fetchIncidents(client, keys),
    enabled: models.isSuccess && keys.length > 0,
    staleTime: 10_000,
  })

  const all = useMemo(() => entries.data ?? [], [entries.data])

  const needle = q.trim().toLowerCase()

  const inTab = useMemo(
    () =>
      all.filter((e) => tab === 'all' || (tab === 'closed') === isClosed(e)),
    [all, tab],
  )

  const inKind = useMemo(
    () => inTab.filter((e) => entryMatches(e, needle)),
    [inTab, needle],
  )

  const { filter, rows: visible } = useRowFilter(inKind)

  const setUp = useMutation({
    mutationFn: () =>
      createStarterModel(client, STARTER_INCIDENT_MODEL, { incidentLog: true }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qualityKeys.all })
      void queryClient.invalidateQueries({
        queryKey: ['ui-port', 'record-models'],
      })
    },
    onError: (e) =>
      toast.error(messageOf(e, t('quality.incidents.empty.couldNotSetUp'))),
  })

  const owners = useOwnerNames()

  const columns = useMemo<RegistryColumn<IncidentEntry>[]>(
    () => [
      {
        id: 'number',
        header: t('quality.incidents.columns.number'),
        size: 110,
        accessorFn: (entry) => entry.identifier,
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
        header: t('quality.incidents.columns.title'),
        size: 280,
        accessorFn: (entry) => entry.title,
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

      ...(modelByKey.size > 1
        ? [
            {
              id: 'kind',
              header: t('quality.incidents.columns.kind'),
              size: 130,
              accessorFn: (entry: IncidentEntry) =>
                modelByKey.get(entry.kind)?.name ?? entry.kind,
            } satisfies RegistryColumn<IncidentEntry>,
          ]
        : []),
      {
        id: 'severity',
        header: t('quality.incidents.columns.severity'),
        size: 90,
        meta: { phone: 'fact' },
        accessorFn: incidentSeverity,
      },
      {
        id: 'details',
        header: t('quality.incidents.columns.details'),
        size: 120,
        meta: { keepSize: true, phone: 'fact' },
        accessorFn: incidentSummary,
        cell: ({ row }) => (
          <span className="truncate text-fg-muted">
            {incidentSummary(row.original)}
          </span>
        ),
      },
      {
        id: 'reported',
        header: t('quality.incidents.columns.reported'),
        size: 120,
        accessorFn: (entry) => entry.created_at,
        cell: ({ row }) => (
          <span className="text-fg-muted">
            {formatDate(row.original.created_at)}
          </span>
        ),
      },
      statusColumn((entry) => ({
        label: readableStatus(entry.status),
        tone: entry.archived_at ? 'stored' : pickerStatus(entry.status).tone,
      })),
      ownerColumn((entry) => entry.created_by_user_id, owners),
      updatedColumn((entry) => entry.updated_at),
    ],
    [modelByKey, owners],
  )

  const arrange = useListArrange({ rows: visible, columns })

  const open = (entry: IncidentEntry) =>
    void navigate({
      to: '/records/$recordId',
      params: { recordId: entry.id },
    })

  function report() {
    const only = logs.length === 1 ? logs[0].key : null

    if (only) {
      setReporting(only)
    } else {
      setChoosing(true)
    }
  }

  const reportButton =
    canWrite && logs.length > 0 ? (
      <Button onClick={report}>{t('quality.incidents.report')}</Button>
    ) : null

  usePageCreate('incident', canWrite && logs.length > 0 ? report : null)

  const noLogs = models.isSuccess && logs.length === 0

  const counts = useMemo(
    () => ({
      open: all.filter((e) => !isClosed(e)).length,
      closed: all.filter(isClosed).length,
      all: all.length,
    }),
    [all],
  )

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListHeader
        title={t('quality.incidents.title')}
        tabs={
          noLogs ? undefined : (
            <Tabs
              mode="state"
              variant="strip"
              label={t('quality.incidents.filterLabel')}
              value={tab}
              onValueChange={(value) => {
                const next = INCIDENT_TABS.find((key) => key === value)

                if (next) setTab(next)
              }}
              items={INCIDENT_TABS.map((key) => ({
                key,
                label: t(`quality.incidents.tabs.${key}`),
                count: entries.data === undefined ? undefined : counts[key],
              }))}
            />
          )
        }
      />
      {noLogs ? null : (
        <ListToolbar
          q={q}
          onSearch={setQ}
          placeholder={t('quality.incidents.searchPlaceholder')}
          label={t('quality.incidents.searchPlaceholder')}
          filter={filter}
          arrange={arrange}
        />
      )}
      <div className="min-h-0 flex-1 overflow-auto max-md:pb-20">
        <IncidentLogBody
          failed={models.isError || entries.isError}
          failure={models.error ?? entries.error}
          onRetry={() => {
            void models.refetch()
            void entries.refetch()
          }}
          noLogs={noLogs}
          canEditModels={canEditModels}
          settingUp={setUp.isPending}
          onSetUp={() => setUp.mutate()}
          busy={models.isPending || entries.isPending}
          visible={visible}
          grid={arrange.grid}
          columns={columns}
          onOpen={open}
          totalEntries={all.length}
          reportButton={reportButton}
        />
        {!canWrite && !models.isPending ? (
          <div className="px-6 pb-4">
            <ReadOnlyNote>{t('quality.incidents.readOnly')}</ReadOnlyNote>
          </div>
        ) : null}
      </div>
      <ChooseLog
        open={choosing}
        onOpenChange={setChoosing}
        logs={logs}
        onChoose={setReporting}
      />
      <NewRecordDialog
        modelKey={reporting}
        onOpenChange={(next) => {
          if (!next) setReporting(null)
        }}
      />
    </div>
  )
}

function IncidentLogBody({
  failed,
  failure,
  onRetry,
  noLogs,
  canEditModels,
  settingUp,
  onSetUp,
  busy,
  visible,
  grid,
  columns,
  onOpen,
  totalEntries,
  reportButton,
}: {
  failed: boolean
  failure: Error | null | undefined
  onRetry: () => void
  noLogs: boolean
  canEditModels: boolean
  settingUp: boolean
  onSetUp: () => void
  busy: boolean
  visible: IncidentEntry[]
  grid: ListArrange<IncidentEntry>['grid']
  columns: RegistryColumn<IncidentEntry>[]
  onOpen: (entry: IncidentEntry) => void
  totalEntries: number
  reportButton: React.ReactNode
}) {
  if (failed) {
    return (
      <ListLoadError
        list={t('common.lists.incidents')}
        error={failure}
        onRetry={onRetry}
      />
    )
  }

  if (noLogs)
    return (
      <NoIncidentLog
        canEditModels={canEditModels}
        settingUp={settingUp}
        onSetUp={onSetUp}
      />
    )

  if (busy || visible.length > 0) {
    return (
      <RegistryGrid
        label={t('quality.incidents.tableLabel')}
        {...grid}
        phoneRows
        columns={columns}
        getRowId={(entry) => entry.id}
        onRowClick={onOpen}
        isLoading={busy}
      />
    )
  }

  return (
    <NoMatchingIncidents
      totalEntries={totalEntries}
      reportButton={reportButton}
    />
  )
}

function NoIncidentLog({
  canEditModels,
  settingUp,
  onSetUp,
}: {
  canEditModels: boolean
  settingUp: boolean
  onSetUp: () => void
}) {
  return (
    <IncidentEmptyState
      title={t('quality.incidents.empty.title')}
      description={
        canEditModels
          ? t('quality.incidents.empty.body')
          : t('quality.incidents.empty.notAllowed')
      }
      action={
        canEditModels ? (
          <Button variant="primary" disabled={settingUp} onClick={onSetUp}>
            {settingUp
              ? t('quality.incidents.empty.settingUp')
              : t('quality.incidents.empty.setUp')}
          </Button>
        ) : undefined
      }
    />
  )
}

function NoMatchingIncidents({
  totalEntries,
  reportButton,
}: {
  totalEntries: number
  reportButton: React.ReactNode
}) {
  const empty = totalEntries === 0

  return (
    <IncidentEmptyState
      title={
        empty
          ? t('quality.incidents.empty.none')
          : t('quality.incidents.empty.filtered')
      }
      description={empty ? t('quality.incidents.empty.noneBody') : undefined}
      action={empty ? (reportButton ?? undefined) : undefined}
    />
  )
}

function IncidentEmptyState({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div role="status" className="flex justify-center px-6">
      <EmptyState
        icon="warn"
        title={title}
        description={description}
        action={action}
      />
    </div>
  )
}

function ChoiceOptions({
  choices,
}: {
  choices: ReadonlyArray<{ value: string; label: string }>
}) {
  return (
    <>
      {choices.map((choice) => (
        <option key={choice.value} value={choice.value}>
          {choice.label}
        </option>
      ))}
    </>
  )
}

function ChooseLog({
  open,
  onOpenChange,
  logs,
  onChoose,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  logs: IncidentModel[]
  onChoose: (modelKey: string) => void
}) {
  const [choice, setChoice] = useState('')
  const selected = choice || logs[0]?.key || ''

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(420px,calc(100vw-32px))]">
        <DialogHeader title={t('quality.incidents.reportChoose')} />
        <DialogBody>
          <Field label={t('quality.incidents.reportChooseLabel')}>
            <Select
              value={selected}
              onChange={(e) => setChoice(e.target.value)}
            >
              <ChoiceOptions
                choices={logs.map((m) => ({ value: m.key, label: m.name }))}
              />
            </Select>
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('quality.limits.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={!selected}
            onClick={() => {
              onOpenChange(false)
              onChoose(selected)
            }}
          >
            {t('quality.incidents.report')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
