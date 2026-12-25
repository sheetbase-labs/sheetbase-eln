import { usePageCreate } from '#/components/shell/page-create'

import { useRowFilter } from '#/components/inventory/row-filter'
import { useListArrange } from '#/components/inventory/list-arrange'
import type { ListArrange } from '#/components/inventory/list-arrange'
import { ownerColumn } from '#/components/inventory/list-columns'
import { useMemo, useRef, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useInstantRows } from '#/lib/instant'
import { requestEntity, useDecideRequest } from './request-instant'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import {
  ListHeader,
  ListToolbar,
  ReadOnlyNote,
} from '#/components/inventory/list'
import { LayoutSwitch, useListLayout } from '#/components/inventory/list-layout'
import type { ListLayout } from '#/components/inventory/list-layout'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { useWorkspaceMemberNames } from '#/components/projects/project-data'
import { DueChip } from '#/components/ui/due-chip'
import { now } from '#/lib/clock'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { Status } from '#/components/ui/status'
import { Tabs } from '#/components/ui/tabs'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  STARTER_REQUESTS,
  createStarterRequest,
  fetchHandledForms,
  fetchRequests,
  isOpenRequest,
  messageOf,
  requestKeys,
} from '#/lib/requests'
import { ObjectLink } from '#/components/ui/object-link'
import { statusIsIn } from '#/lib/workflow-words'
import type { RequestRow } from '#/lib/requests'

import { DecideRequestDialog } from './decide-request-dialog'
import { RequestFormDialog, useRequestForms } from './request-form-dialog'
import { RequestsBoard } from './requests-board'
import {
  requestStatusWord,
  requestNeededBy,
  requestSummary,
  requestText,
  statusTone,
} from './requests-shared'

const REQUEST_TABS = ['mine', 'triage', 'all'] as const

const STARTER_REQUESTS_BY_KEY = new Map(
  STARTER_REQUESTS.map((starter) => [starter.key, starter]),
)

type RequestTab = (typeof REQUEST_TABS)[number]

/** On a narrow screen the date and who asked outlast the long details. */
const KEEP = ['neededBy', 'owner']

function requestColumns({
  formByKey,
  names,
  handled,
  tab,
  onDecide,
}: {
  formByKey: ReadonlyMap<string, { name: string }>
  names: ReadonlyMap<string, string> | undefined
  handled: ReadonlySet<string>

  tab: RequestTab
  onDecide: (request: RequestRow) => void
}): RegistryColumn<RequestRow>[] {
  const columns: RegistryColumn<RequestRow>[] = [
    {
      id: 'number',
      header: t('requests.columns.number'),
      size: 110,
      accessorFn: (r) => r.identifier,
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
      header: t('requests.columns.title'),
      size: 280,
      accessorFn: (r) => r.title,
      cell: ({ row }) => (
        <span className="truncate text-fg">{row.original.title}</span>
      ),
    },
    {
      id: 'form',
      header: t('requests.columns.form'),
      size: 150,
      accessorFn: (r) => formByKey.get(r.kind)?.name ?? r.kind,
      cell: ({ row }) => (
        <span className="truncate">
          {formByKey.get(row.original.kind)?.name ?? row.original.kind}
        </span>
      ),
    },
    {
      id: 'summary',
      header: t('requests.columns.summary'),
      size: 220,
      meta: { phone: 'fact' },
      accessorFn: requestSummary,
      cell: ({ row }) => (
        <span className="truncate text-fg-muted">
          {requestSummary(row.original)}
        </span>
      ),
    },
    {
      id: 'neededBy',
      header: t('requests.columns.neededBy'),
      size: 124,
      meta: { phone: 'fact' },
      accessorFn: requestNeededBy,
      cell: ({ row }) => (
        <DueChip
          due={requestNeededBy(row.original)}
          now={now()}
          done={!isOpenRequest(row.original.status, row.original.kind)}
        />
      ),
    },
    {
      id: 'status',
      header: t('requests.columns.status'),
      size: 130,
      accessorFn: (r) => requestStatusWord(r.status, r.kind),
      cell: ({ row }) => (
        <Status tone={statusTone(row.original.status, row.original.kind)}>
          {requestStatusWord(row.original.status, row.original.kind)}
        </Status>
      ),
    },
    ownerColumn(
      (r) => r.created_by_user_id,
      names,
      t('requests.columns.asker'),
    ),
    {
      id: 'asked',
      header: t('requests.columns.asked'),
      size: 120,
      accessorFn: (r) => r.created_at,
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {formatDate(row.original.created_at)}
        </span>
      ),
    },
    {
      id: 'actions',
      header: '',
      size: 110,
      cell: ({ row }) =>
        handled.has(row.original.kind) &&
        isOpenRequest(row.original.status, row.original.kind) ? (
          <Button
            size="sm"
            onClick={(event) => {
              event.stopPropagation()
              onDecide(row.original)
            }}
          >
            {t('requests.decide.handle')}
          </Button>
        ) : null,
    },
  ]

  return columns.filter(
    ({ id }) =>
      (id !== 'form' || formByKey.size > 1) &&
      (id !== 'actions' || tab !== 'mine'),
  )
}

function emptyCopyFor(tab: RequestTab) {
  if (tab === 'mine') {
    return {
      title: t('requests.empty.mine'),
      body: t('requests.empty.mineBody'),
    }
  }

  if (tab === 'triage') {
    return {
      title: t('requests.empty.triage'),
      body: t('requests.empty.triageBody'),
    }
  }

  return { title: t('requests.empty.all'), body: undefined }
}

function RequestsTabs({
  tab,
  onTabChange,
  mine,
  waiting,
  all,
  pending,
  showTriage,
}: {
  tab: RequestTab
  onTabChange: (tab: RequestTab) => void
  mine: number
  waiting: number
  all: number
  pending: boolean
  showTriage: boolean
}) {
  const count = (value: number) => (pending ? undefined : value)

  const items = [
    {
      key: 'mine',
      label: t('requests.tabs.mine'),
      count: count(mine),
    },
    ...(showTriage
      ? [
          {
            key: 'triage',
            label: t('requests.tabs.triage'),
            count: count(waiting),
          },
        ]
      : []),
    {
      key: 'all',
      label: t('requests.tabs.all'),
      count: count(all),
    },
  ]

  return (
    <Tabs
      mode="state"
      variant="strip"
      label={t('requests.title')}
      value={tab}
      onValueChange={(value) => {
        const next = REQUEST_TABS.find((item) => item === value)

        if (next) onTabChange(next)
      }}
      items={items}
    />
  )
}

function NoFormsYet({
  canEditModels,
  pending,
  onSetUp,
}: {
  canEditModels: boolean
  pending: boolean
  onSetUp: (key: string) => void
}) {
  return (
    <div role="status" className="flex justify-center px-6">
      <EmptyState
        icon="inbox"
        title={t('requests.empty.noForms')}
        description={
          canEditModels
            ? t('requests.empty.noFormsBody')
            : t('requests.empty.noFormsNotAllowed')
        }
        action={
          canEditModels ? (
            <div className="flex flex-wrap justify-center gap-2">
              {STARTER_REQUESTS.map((starter) => (
                <Button
                  key={starter.key}
                  variant="primary"
                  disabled={pending}
                  onClick={() => onSetUp(starter.key)}
                >
                  {pending
                    ? t('requests.empty.settingUp')
                    : t('requests.empty.setUp', {
                        name: starter.name.toLowerCase(),
                      })}
                </Button>
              ))}
            </div>
          ) : undefined
        }
      />
    </div>
  )
}

function NothingToShow({
  searched,
  title,
  body,
  action,
}: {
  searched: boolean
  title: string
  body: string | undefined
  action: ReactNode
}) {
  return (
    <div role="status" className="flex justify-center px-6">
      <EmptyState
        icon="inbox"
        title={searched ? t('requests.empty.filtered') : title}
        description={searched ? undefined : body}
        action={action}
      />
    </div>
  )
}

function splitRequests(
  all: RequestRow[],
  userId: string,
  handled: ReadonlySet<string>,
) {
  const mine = all.filter((request) => request.created_by_user_id === userId)

  const waiting = all.filter(
    (request) =>
      statusIsIn(request.kind, request.status, 'not_started', ['requested']) &&
      handled.has(request.kind),
  )

  return { mine, waiting }
}

function visibleRequests({
  tab,
  all,
  mine,
  waiting,
  needle,
  names,
}: {
  tab: RequestTab
  all: RequestRow[]
  mine: RequestRow[]
  waiting: RequestRow[]
  needle: string
  names: ReadonlyMap<string, string> | undefined
}): RequestRow[] {
  const inTab = tab === 'mine' ? mine : tab === 'triage' ? waiting : all

  if (needle === '') return inTab

  const matching: RequestRow[] = []

  for (const request of inTab) {
    const name = names?.get(request.created_by_user_id) ?? ''
    const text: string = requestText(request, name)

    if (text.includes(needle)) matching.push(request)
  }

  return matching
}

function boardFor(
  layout: ListLayout,
  props: ComponentProps<typeof RequestsBoard>,
): ReactNode {
  return layout === 'board' ? <RequestsBoard {...props} /> : null
}

function RequestsRows({
  board,
  grid,
  columns,
  onOpen,
  loading,
}: {
  board: ReactNode
  grid: ListArrange<RequestRow>['grid']
  columns: RegistryColumn<RequestRow>[]
  onOpen: (request: RequestRow) => void
  loading: boolean
}) {
  return (
    board ?? (
      <RegistryGrid
        label={t('requests.tableLabel')}
        {...grid}
        keepColumns={KEEP}
        phoneRows
        columns={columns}
        getRowId={(request) => request.id}
        selectable
        onRowClick={onOpen}
        isLoading={loading}
      />
    )
  )
}

function RequestsListArea({
  failing,
  loadError,
  onRetry,
  noForms,
  canEditModels,
  setUpPending,
  onSetUp,
  loading,
  visible,
  grid,
  columns,
  onOpen,
  searched,
  empty,
  newButton,
  tab,
  readOnly,
  board,
}: {
  failing: boolean
  loadError: Error | null | undefined
  onRetry: () => void
  noForms: boolean
  canEditModels: boolean
  setUpPending: boolean
  onSetUp: (key: string) => void
  loading: boolean
  visible: RequestRow[]
  grid: ListArrange<RequestRow>['grid']
  columns: RegistryColumn<RequestRow>[]
  onOpen: (request: RequestRow) => void
  searched: boolean
  empty: { title: string; body: string | undefined }
  newButton: ReactNode
  tab: RequestTab
  readOnly: boolean

  board: ReactNode
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto max-md:pb-20">
      {failing ? (
        <ListLoadError
          list={t('common.lists.requests')}
          error={loadError}
          onRetry={onRetry}
        />
      ) : noForms ? (
        <NoFormsYet
          canEditModels={canEditModels}
          pending={setUpPending}
          onSetUp={onSetUp}
        />
      ) : loading || visible.length > 0 ? (
        <RequestsRows
          board={board}
          grid={grid}
          columns={columns}
          onOpen={onOpen}
          loading={loading}
        />
      ) : (
        <NothingToShow
          searched={searched}
          title={empty.title}
          body={empty.body}
          action={tab === 'mine' ? newButton : undefined}
        />
      )}
      {readOnly ? (
        <div className="px-6 pb-4">
          <ReadOnlyNote>{t('requests.readOnly')}</ReadOnlyNote>
        </div>
      ) : null}
    </div>
  )
}

export function RequestsPage({
  userId,
  canWrite,
  canEditModels,
  tab,
  onTabChange,
}: {
  userId: string
  canWrite: boolean
  canEditModels: boolean
  tab: RequestTab
  onTabChange: (tab: RequestTab) => void
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [q, setQ] = useState('')
  const [composing, setComposing] = useState(false)
  const [layout, setLayout] = useListLayout('requests')
  const [deciding, setDeciding] = useState<RequestRow | null>(null)
  const [typedNote, setTypedNote] = useState('')

  // A decision shows at once and saves behind. If the server refuses, the
  // request goes back, the reason is shown and the dialog reopens with the
  // note that was typed.
  const decide = useDecideRequest({
    onSaved: (input) =>
      toast.success(
        t('requests.decide.saved', {
          status: t(`requests.statuses.${input.decision}`).toLowerCase(),
        }),
      ),
    onFailed: (_error, input) => {
      setTypedNote(input.note)
      setDeciding(failedRows.current.get(input.id) ?? null)
    },
  })

  const failedRows = useRef(new Map<string, RequestRow>())

  const formsQuery = useRequestForms()
  const forms = useMemo(() => formsQuery.data ?? [], [formsQuery.data])
  const kinds = useMemo(() => forms.map((f) => f.model_key), [forms])

  const formByKey = useMemo(
    () => new Map(forms.map((f) => [f.model_key, f] as const)),
    [forms],
  )

  const requests = useQuery({
    queryKey: requestKeys.list(kinds),
    queryFn: () => fetchRequests(notebookDataClient, kinds),
    enabled: formsQuery.isSuccess && kinds.length > 0,
    staleTime: 10_000,
  })

  const handledQuery = useQuery({
    queryKey: requestKeys.handled,
    queryFn: () => fetchHandledForms(notebookDataClient),
    enabled: formsQuery.isSuccess && kinds.length > 0,
    staleTime: 30_000,
  })

  const handled = useMemo(
    () => new Set(handledQuery.data ?? []),
    [handledQuery.data],
  )

  const names = useWorkspaceMemberNames().data
  // The requests as shown now, a decision in flight drawn over them.
  const shown = useInstantRows(requestEntity, requests.data)
  const all = useMemo(() => shown ?? [], [shown])

  const { mine, waiting } = splitRequests(all, userId, handled)

  const showTriage = handled.size > 0

  const needle = q.trim().toLowerCase()

  const inTabRows = visibleRequests({
    tab,
    all,
    mine,
    waiting,
    needle,
    names,
  })

  const { filter, rows: visible } = useRowFilter(inTabRows, all)

  const setUp = useMutation({
    mutationFn: async (key: string) => {
      const starter = STARTER_REQUESTS_BY_KEY.get(key)

      if (starter) await createStarterRequest(notebookDataClient, starter)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: requestKeys.all })
      void queryClient.invalidateQueries({
        queryKey: ['ui-port', 'record-models'],
      })
    },
    onError: (e) =>
      toast.error(messageOf(e, t('requests.empty.couldNotSetUp'))),
  })

  const columns = useMemo(
    () =>
      requestColumns({ formByKey, names, handled, tab, onDecide: setDeciding }),
    [formByKey, names, handled, tab],
  )

  const arrange = useListArrange({ rows: visible, columns })

  const open = (request: RequestRow) =>
    void navigate({
      to: '/records/$recordId',
      params: { recordId: request.id },
    })

  const noForms = formsQuery.isSuccess && forms.length === 0

  const canCompose = canWrite && forms.length > 0

  const newButton = canCompose ? (
    <Button onClick={() => setComposing(true)}>
      {t('requests.newRequest')}
    </Button>
  ) : null

  usePageCreate('request', () => setComposing(true), canCompose)

  const empty = emptyCopyFor(tab)

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <ListHeader
        title={t('requests.title')}
        tabs={
          forms.length > 0 ? (
            <RequestsTabs
              tab={tab}
              onTabChange={onTabChange}
              mine={mine.length}
              waiting={waiting.length}
              all={all.length}
              pending={requests.isPending}
              showTriage={showTriage}
            />
          ) : undefined
        }
      />
      {noForms ? null : (
        <ListToolbar
          q={q}
          onSearch={setQ}
          placeholder={t('requests.searchPlaceholder')}
          label={t('requests.searchPlaceholder')}
          filter={filter}
          arrange={layout === 'board' ? undefined : arrange}
          layout={<LayoutSwitch value={layout} onChange={setLayout} />}
        />
      )}
      <RequestsListArea
        failing={formsQuery.isError || requests.isError}
        loadError={formsQuery.error ?? requests.error}
        onRetry={() => {
          void formsQuery.refetch()
          void requests.refetch()
        }}
        noForms={noForms}
        canEditModels={canEditModels}
        setUpPending={setUp.isPending}
        onSetUp={(key) => setUp.mutate(key)}
        loading={formsQuery.isPending || requests.isPending}
        visible={visible}
        grid={arrange.grid}
        columns={columns}
        onOpen={open}
        searched={needle !== ''}
        empty={empty}
        newButton={newButton}
        tab={tab}
        readOnly={!canWrite && !formsQuery.isPending}
        board={boardFor(layout, {
          rows: visible,
          formNames: formByKey,
          askerNames: names,
          handled,
          isLoading: requests.isPending,
        })}
      />
      <RequestFormDialog
        open={composing}
        onOpenChange={setComposing}
        forms={forms}
      />
      <DecideRequestDialog
        request={deciding}
        typedNote={typedNote}
        onDecide={(request, decision, note) => {
          failedRows.current.set(request.id, request)
          setTypedNote('')
          setDeciding(null)
          void decide.run({ id: request.id, decision, note })
        }}
        askerName={
          deciding ? (names?.get(deciding.created_by_user_id) ?? '') : ''
        }
        onClose={() => setDeciding(null)}
      />
    </div>
  )
}
