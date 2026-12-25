import { useSectionListShown } from '#/lib/use-section-list-shown'
import { factsLine } from '#/components/inventory/phone-facts'
import { useWithoutHeld } from '#/lib/background-tasks/hold'
import { usePageCreate } from '#/components/shell/page-create'
import { useEffect, useMemo, useState } from 'react'
import { ListLoadError } from '#/components/ui/list-load-error'
import { listFailed } from '#/lib/list-failed'
import { useScrollLoad } from '#/lib/use-scroll-load'
import { z } from 'zod'

import { ObjectLink } from '#/components/ui/object-link'
import { FillFromText } from '#/components/assist/fill-from-text'
import { addedFillFields } from '#/lib/assist-fill-fields'
import { PickerSelect } from '#/components/record-picker/entity-picker'
import { projectOption } from '#/components/record-picker/entity-options'
import { Select } from '#/components/ui/select'
import { Link, Outlet, createFileRoute, redirect } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { IconButton } from '#/components/ui/icon-button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import {
  NO_PROJECT_ACCESS_BODY,
  noProjectAccessTitle,
  useHasProjectAccess,
} from '#/components/projects/project-access'
import { Status } from '#/components/ui/status'
import { LocationPath, shortLocation } from '#/components/ui/location-path'
import { EmptyState } from '#/components/ui/empty-state'
import { useOpenRow } from '#/components/workspace/workspace-navigation'
import { samplePath } from '#/lib/navigation'
import {
  RegistryGrid,
  rightAligned,
  useRowFocus,
} from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { Field, Input } from '#/components/ui/input'
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { toast } from '#/components/ui/sonner'
import {
  ListFooter,
  ListHeader,
  ListToolbar,
  MobileList,
  hiddenCount,
} from '#/components/inventory/list'
import { Tabs } from '#/components/ui/tabs'
import { BulkRegisterDialog } from '#/components/samples/bulk-register-dialog'
import { SampleInspector } from '#/components/samples/sample-inspector'
import { PlaceField } from '#/components/samples/place-field'
import { useBulkSelection } from '#/components/inventory/bulk-selection'
import { RecordBulkBar } from '#/components/inventory/record-bulk-bar'
import {
  SAMPLE_LIST_PAGE_SIZE,
  sampleListQueryKeys,
  toSampleListRow,
  useProjectNames,
  useWritableProjectNames,
  useSampleList,
  useSampleTabCounts,
  useStorageLocations,
  SAMPLE_FILTER_COLUMNS,
  sampleInTab,
} from '#/components/samples/samples-data'
import type { SampleListRow } from '#/components/samples/samples-data'
import { sampleEntity, sampleGuess } from '#/components/samples/sample-instant'
import { useBulkInstant } from '#/components/inventory/bulk-instant'
import { useInstantRows } from '#/lib/instant'
import { parseCreateContext } from '#/lib/create-context-search'
import { filterSearch, filterToPostgrest } from '#/lib/list-filter'
import type { FilterParam } from '#/lib/search-filter'
import type { ListFilter } from '#/components/inventory/list-filter'
import { useListFilter } from '#/components/inventory/use-list-filter'
import { useSampleFilterFields } from '#/components/samples/sample-filter-fields'
import { linkExperimentToSample } from '#/lib/notebook-create'
import { hasCapability } from '#/lib/capability'
import {
  MoveInMenuItem,
  useCanMoveIn,
} from '#/components/move-in/move-in-entry'
import { createSample, fetchSample } from '#/lib/samples'
import { moveSampleToPosition } from '#/lib/storage-positions'
import { soleProjectId } from '#/lib/sole-project'
import type { PlaceChoice } from '#/lib/storage-positions'
import { canManageSettings } from '#/lib/settings-access'
import {
  AddedFieldsFormSection,
  useAddedFieldDraft,
} from '#/components/models/added-fields'
import { addedFieldColumns } from '#/components/models/added-field-columns'
import { useBuiltInModelFields } from '#/components/models/built-in-model-data'
import { notebookDataClient } from '#/lib/notebook-data'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { requireBuiltInModel } from '#/lib/built-in-models'
import type { ModelFieldRecordValues } from '#/lib/model-fields'
import { saveNewObjectFields } from '#/lib/model-subtypes'
import { useListView } from '#/lib/list-views'
import { useListArrange } from '#/components/inventory/list-arrange'
import type { ListArrange } from '#/components/inventory/list-arrange'
import {
  ownerColumn,
  updatedColumn,
  useOwnerNames,
} from '#/components/inventory/list-columns'
import { t } from '#/copy'

const SAMPLE_MODEL = requireBuiltInModel('sample')

const tabs = [
  'instock',
  'mine',
  'awaiting',
  'quarantine',
  'consumed',
  'archived',
] as const

type SampleTab = (typeof tabs)[number]

const tabLabel: Record<SampleTab, string> = {
  instock: t('library.samples.list.inStock'),
  mine: t('library.samples.list.mine'),
  awaiting: t('library.samples.list.reserved'),
  quarantine: t('library.samples.list.quarantine'),
  consumed: t('library.samples.list.consumed'),
  archived: t('library.samples.list.archived'),
}

interface SamplesSearch {
  q?: string
  filter?: FilterParam
  tab?: SampleTab
  new?: boolean
  bulk?: boolean
  selected?: string
  project?: string
  experiment?: string
  returnTo?: string
}

const textParam = z.string().optional().catch(undefined)

const namedParam = z.string().min(1).optional().catch(undefined)

export const Route = createFileRoute('/samples')({
  validateSearch: (search): SamplesSearch => ({
    ...parseCreateContext(search),
    q: textParam.parse(search.q),
    ...filterSearch(search.filter),

    project: namedParam.parse(search.project),
    selected: textParam.parse(search.selected),
    tab:
      search.tab === 'mine' ||
      search.tab === 'awaiting' ||
      search.tab === 'quarantine' ||
      search.tab === 'consumed' ||
      search.tab === 'archived' ||
      search.tab === 'instock'
        ? search.tab
        : undefined,
    new: search.new === true || search.new === 'true' || undefined,
    bulk: search.bulk === true || search.bulk === 'true' || undefined,
  }),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: SamplesRoute,
})

function SamplesRoute() {
  const isIndex = useSectionListShown()

  return isIndex ? <SamplesList /> : <Outlet />
}

interface RegisterSampleInput {
  projectId: string | null
  title: string
  sampleType?: string
  quantity?: string
  quantityUnit?: string
  place?: PlaceChoice | null
  customFields?: ModelFieldRecordValues['customFields']
  typeKey?: string | null
  typeFields?: ModelFieldRecordValues['customFields']
}

async function registerSample(
  input: RegisterSampleInput,
  experimentId: string | undefined,
) {
  let created = await createSample(notebookDataClient, {
    projectId: input.projectId,
    title: input.title,
    customFields: input.customFields,
    properties: {
      sampleType: input.sampleType,
      quantity: input.quantity ? Number(input.quantity) : undefined,
      quantityUnit: input.quantityUnit,
      storageLocation:
        input.place?.kind === 'text'
          ? input.place.text.trim() || undefined
          : undefined,
    },
  })

  if (input.place?.kind === 'position') {
    const placed = await moveSampleToPosition(notebookDataClient, {
      recordId: created.id,
      positionId: input.place.position.id,
      expectedMetadataVersion: created.metadataVersion,
    })

    created = { ...created, metadataVersion: placed.metadata_version }
  }

  if (input.typeKey) {
    const typed = await saveNewObjectFields(
      notebookDataClient,
      SAMPLE_MODEL,
      created.id,
      input.typeKey,
      input.typeFields ?? {},
    )

    created = {
      ...created,
      identifier: typed.identifier ?? created.identifier,
    }
  }

  let linkError: string | null = null

  if (experimentId) {
    try {
      await linkExperimentToSample(notebookDataClient, experimentId, {
        identifier: created.identifier,
        recordId: created.id,
      })
    } catch (error) {
      linkError =
        error instanceof Error
          ? error.message
          : t('library.samples.list.theLinkWasRefused')
    }
  }

  return { created, linkError }
}

function sampleColumns({
  selectedUuid,
  openSample,
  addedFields,
  recordsById,
  owners,
}: {
  selectedUuid: string | undefined
  openSample: (row: SampleListRow, event: React.MouseEvent) => void
  addedFields: Parameters<typeof addedFieldColumns<SampleListRow>>[0]
  recordsById: Map<string, SampleRecordValue>
  owners: ReadonlyMap<string, string> | undefined
}): RegistryColumn<SampleListRow>[] {
  return [
    {
      id: 'identifier',
      header: t('library.samples.list.id'),
      accessorFn: (s) => s.id,
      enableHiding: false,
      cell: ({ row }) => (
        <ObjectLink kind="sample" identifier={row.original.id} />
      ),
    },
    {
      id: 'name',
      header: t('library.samples.list.name'),
      accessorFn: (s) => s.name,
      cell: ({ row }) => (
        <Link
          to="/samples/$sampleId"
          params={{ sampleId: row.original.uuid }}
          onClick={(event) => openSample(row.original, event)}
          className={
            row.original.uuid === selectedUuid ? 'font-medium' : undefined
          }
        >
          {row.original.name}
        </Link>
      ),
    },
    {
      id: 'type',
      header: t('library.samples.list.type'),
      accessorFn: (s) => s.type,
    },
    {
      id: 'quantity',
      header: t('library.samples.list.quantity'),
      accessorFn: (s) => s.quantity,

      enableSorting: false,
      meta: rightAligned<SampleListRow>().meta,
    },
    {
      id: 'location',
      header: t('library.samples.list.location'),
      size: 240,
      accessorFn: (s) => s.location,
      cell: ({ row }) => <LocationPath path={row.original.location} />,
    },
    ...addedFieldColumns<SampleListRow>(
      addedFields,
      (s) => recordsById.get(s.uuid)?.customFields,
    ),
    {
      id: 'status',
      size: 200,
      header: t('library.samples.list.status'),
      accessorFn: (s) => s.status.label,
      cell: ({ row }) => (
        <Status tone={row.original.status.tone}>
          {row.original.status.label}
        </Status>
      ),
    },
    ownerColumn((s) => s.ownerId, owners),
    updatedColumn((s) => s.updatedAt),
  ]
}

function emptyTitle({
  query,
  searchQuery,
  tab,
  tabName,
  hasProjectAccess,
}: {
  query: string
  searchQuery: string
  tab: SampleTab
  tabName: string
  hasProjectAccess: boolean | undefined
}): string {
  if (hasProjectAccess === false) return noProjectAccessTitle('samples')

  if (query) return t('library.samples.list.noSamplesMatch', { q: searchQuery })

  if (tab === 'archived') return t('library.samples.list.noArchivedSamples')

  if (tab === 'instock') return t('library.samples.list.noSamplesInStock')

  return t('library.samples.list.nothingIn', { tab: tabName })
}

function SamplesEmpty({
  query,
  searchQuery,
  tab,
  tabName,
  hasProjectAccess,
}: {
  query: string
  searchQuery: string
  tab: SampleTab
  tabName: string
  hasProjectAccess: boolean | undefined
}) {
  return (
    <div role="status" className="flex justify-center px-6">
      <EmptyState
        className="items-center py-14 text-center"
        icon={query ? 'search' : 'beaker'}
        title={emptyTitle({
          query,
          searchQuery,
          tab,
          tabName,
          hasProjectAccess,
        })}
        description={
          hasProjectAccess === false
            ? NO_PROJECT_ACCESS_BODY
            : query
              ? t('library.samples.list.searchLooksAtIdName')
              : tab === 'archived'
                ? t('library.samples.list.archivedStayHere')
                : t('library.samples.list.registerASampleOrImport')
        }
        action={
          query || tab !== 'instock' ? (
            <Button
              nativeButton={false}
              render={
                <Link
                  to="/samples"
                  search={{ tab: tab === 'instock' ? undefined : tab }}
                />
              }
            >
              {query
                ? t('library.samples.list.clearSearch')
                : t('library.samples.list.backToInStock')}
            </Button>
          ) : undefined
        }
      />
    </div>
  )
}

function SamplesListActions({
  canWrite,
  onRegisterFromList,
}: {
  canWrite: boolean
  onRegisterFromList: () => void
}) {
  const canMoveIn = useCanMoveIn()

  const importChoices = (
    <DropdownMenuContent align="end" className="w-56">
      {canMoveIn ? <MoveInMenuItem /> : null}
      <DropdownMenuItem onClick={onRegisterFromList}>
        {t('library.samples.list.registerFromList')}
      </DropdownMenuItem>
    </DropdownMenuContent>
  )

  return (
    <>
      <IconButton
        variant="secondary"
        icon="scan"
        label={t('library.samples.list.scanLabel')}
        nativeButton={false}
        render={<Link to="/scan" />}
      />
      {/* Import is one door with two ways in: a file, or rows pasted from a
          list. A phone has room for two actions: Import sits in More. */}
      {canWrite ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button className="max-md:hidden">
                {t('common.actions.import')}
              </Button>
            }
          />
          {importChoices}
        </DropdownMenu>
      ) : null}
      {canWrite ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <IconButton
                variant="secondary"
                className="md:hidden"
                icon="more"
                label={t('common.actions.more')}
              />
            }
          />
          {importChoices}
        </DropdownMenu>
      ) : null}
    </>
  )
}

function reportRegisteredSample(
  {
    created,
    linkError,
  }: { created: SampleRecordValue; linkError: string | null },
  {
    queryClient,
    goTo,
    experimentId,
    experimentLabel,
    returnTo,
  }: {
    queryClient: QueryClient
    goTo: SamplesNavigate
    experimentId: string | undefined
    experimentLabel: string | undefined
    returnTo: string | undefined
  },
) {
  void queryClient.invalidateQueries({ queryKey: sampleListQueryKeys.page })

  if (experimentId) {
    void queryClient.invalidateQueries({
      queryKey: ['ui-port', 'experiment-links', experimentId],
    })
  }

  toast(
    linkError
      ? t('library.samples.list.sampleRegisteredNotLinked')
      : t('library.samples.list.sampleRegistered'),
    linkError
      ? {
          description: t('library.samples.list.itCouldNotBeLinked', {
            linkError,
          }),
        }
      : experimentId
        ? {
            description: t('library.samples.list.isLinkedTo', {
              identifier: created.identifier,
              identifier2:
                experimentLabel ?? t('library.samples.list.theExperiment'),
            }),
          }
        : undefined,
  )

  if (experimentId && !linkError) {
    void goTo({
      href:
        returnTo ?? `/experiments/${encodeURIComponent(experimentId)}/samples`,
    })

    return
  }

  void goTo({
    to: '/samples/$sampleId',
    params: { sampleId: created.id },
  })
}

function useLinkedSampleTab({
  selectedId,
  tab,
  projects,
  userId,
  navigate,
}: {
  selectedId: string | undefined
  tab: SampleTab
  projects: ProjectNames | undefined
  userId: string
  navigate: SamplesNavigate
}) {
  const linkedQuery = useQuery({
    queryKey: ['ui-port', 'samples', 'linked', selectedId],
    queryFn: () => fetchSample(notebookDataClient, selectedId ?? ''),
    enabled: Boolean(selectedId),
    staleTime: 15_000,
  })

  const linked = linkedQuery.data
    ? toSampleListRow(linkedQuery.data, projects ?? new Map(), userId)
    : undefined

  const linkedTab =
    linked && !linked.tabs.includes(tab)
      ? tabs.find((item) => linked.tabs.includes(item))
      : undefined

  useEffect(() => {
    if (!linkedTab) return
    void navigate({
      to: '/samples',
      search: (s) => ({
        ...s,
        tab: linkedTab === 'instock' ? undefined : linkedTab,
        q: undefined,
      }),
      replace: true,
    })
  }, [linkedTab, navigate])
}

function SamplesListHeader({
  counts,
  tab,
  searchQuery,
  filterParam,
  canWrite,
  onRegisterFromList,
}: {
  counts: ReturnType<typeof useSampleTabCounts>['data']
  tab: SampleTab
  searchQuery: string
  filterParam: FilterParam | undefined
  canWrite: boolean
  onRegisterFromList: () => void
}) {
  return (
    <ListHeader
      title={t('library.samples.list.samples')}
      actions={
        <SamplesListActions
          canWrite={canWrite}
          onRegisterFromList={onRegisterFromList}
        />
      }
      tabs={
        <Tabs
          mode="url"
          label={t('library.samples.list.sampleLists')}
          value={tab}
          items={tabs.map((item) => ({
            key: item,
            label: tabLabel[item],
            count: counts ? counts[item] : undefined,
            link: {
              to: '/samples',
              search: {
                tab: item === 'instock' ? undefined : item,
                q: searchQuery,
                filter: filterParam,
              },
            },
          }))}
        />
      }
    />
  )
}

function useHiddenSamples({
  userId,
  searching,
  tab,
  shown,
}: {
  userId: string
  searching: boolean
  tab: SampleTab
  shown: number | undefined
}) {
  const all = useSampleTabCounts(userId, undefined)

  if (!searching || shown == null) return 0

  return hiddenCount(all.data?.[tab], shown)
}

function SamplesList() {
  const { context } = Route.useRouteContext()
  const search = Route.useSearch()
  const goTo = Route.useNavigate()

  const openSample = useOpenRow<SampleListRow>(
    goTo,
    (row) => samplePath(row.uuid),
    (row) => row.name,
  )

  const projects = useProjectNames()
  const queryClient = useQueryClient()
  const canWrite = hasCapability(context.workspace?.role, 'record.create')
  const tab: SampleTab = search.tab ?? 'instock'
  const [selected, setSelected] = useState<string | null>(null)
  const bulk = useBulkSelection()
  const [limit, setLimit] = useState(SAMPLE_LIST_PAGE_SIZE)
  const q = (search.q ?? '').trim()

  const view = useListView('samples')

  const filter = useListFilter(useSampleFilterFields())
  const filterClause = filterToPostgrest(filter.tree, SAMPLE_FILTER_COLUMNS)

  const page = useSampleList(
    tab,
    context.user.id,
    q || undefined,
    limit,
    undefined,
    view.sorting,
    filterClause,
  )

  const tabCounts = useSampleTabCounts(
    context.user.id,
    q || undefined,
    undefined,
    filterClause,
  )

  const counts = tabCounts.data

  const hidden = useHiddenSamples({
    userId: context.user.id,
    searching: Boolean(q || filterClause),
    tab,
    shown: counts?.[tab],
  })

  const onScrollLoad = useScrollLoad({
    hasMore: Boolean(counts && limit < counts[tab] && !page.isFetching),
    loading: page.isFetching,
    onLoad: () => setLimit((current) => current + SAMPLE_LIST_PAGE_SIZE),
  })

  // Rows as shown now: the server's page with saves still in flight drawn
  // over it. Paging, sorting and filtering stay on the server.
  const keep = useMemo(
    () => sampleInTab(tab, context.user.id),
    [tab, context.user.id],
  )

  const shown = useInstantRows(sampleEntity, page.data, keep)

  const rows = useMemo(
    () =>
      (shown ?? []).map((r) =>
        toSampleListRow(r, projects.data ?? new Map(), context.user.id),
      ),
    [shown, projects.data, context.user.id],
  )

  const visible = useWithoutHeld(rows, (r) => r.uuid)
  const hasProjectAccess = useHasProjectAccess()

  const recordsById = useMemo(
    () => new Map((shown ?? []).map((r) => [r.id, r])),
    [shown],
  )

  const addedFields = useBuiltInModelFields('sample')
  const owners = useOwnerNames()

  const writableProjects = useWritableProjectNames()

  const projectOptions = [
    ...(writableProjects.data ?? new Map()).entries(),
  ].map(([id, title]) => ({ id, title }))

  const locationsQuery = useStorageLocations()
  const locations = locationsQuery.data ?? []
  const sel = visible.find((r) => r.uuid === (selected ?? search.selected))

  useLinkedSampleTab({
    selectedId: search.selected,
    tab,
    projects: projects.data,
    userId: context.user.id,
    navigate: goTo,
  })

  const columns = useMemo<RegistryColumn<SampleListRow>[]>(
    () =>
      sampleColumns({
        selectedUuid: sel?.uuid,
        openSample,
        addedFields: addedFields.data,
        recordsById,
        owners,
      }),
    [sel?.uuid, openSample, addedFields.data, recordsById, owners],
  )

  const arrange = useListArrange({ rows: visible, columns, view })

  const { rowSelection, onRowSelectionChange } = useRowFocus(
    sel?.uuid ?? null,
    setSelected,
  )

  const forExperiment = useQuery({
    queryKey: ['ui-port', 'samples', 'register-for', search.experiment],
    queryFn: () =>
      notebookDataClient
        .list<{
          id: string
          identifier: string
          project_id: string | null
        }>(
          'records',
          `?id=eq.${encodeURIComponent(search.experiment ?? '')}&kind=eq.experiment&select=id,identifier,project_id&limit=1`,
        )
        .then((found) => found[0] ?? null),
    enabled: Boolean(search.experiment),
  })

  const defaultProjectId =
    search.project ?? forExperiment.data?.project_id ?? undefined

  const create = useMutation({
    mutationFn: (input: RegisterSampleInput) =>
      registerSample(input, search.experiment),
    onError: (error) => {
      const message = error instanceof Error ? error.message : ''
      toast.error(
        /row-level security|permission denied/i.test(message)
          ? t('library.samples.list.noPermission')
          : message || t('library.samples.list.registerFailed'),
      )
    },
    onSuccess: (result) =>
      reportRegisteredSample(result, {
        queryClient,
        goTo,
        experimentId: search.experiment,
        experimentLabel: forExperiment.data?.identifier,
        returnTo: search.returnTo,
      }),
  })

  usePageCreate(
    'sample',

    () => goTo({ to: '/samples', search: (s) => ({ ...s, new: true }) }),
    canWrite,
  )

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <SamplesListHeader
          counts={counts}
          tab={tab}
          searchQuery={q}
          filterParam={search.filter}
          canWrite={canWrite}
          onRegisterFromList={() =>
            goTo({ to: '/samples', search: (s) => ({ ...s, bulk: true }) })
          }
        />
        <SamplesListBody
          filter={filter}
          page={page}
          visible={visible}
          arrange={arrange}
          columns={columns}
          bulk={bulk}
          rowSelection={rowSelection}
          onRowSelectionChange={onRowSelectionChange}
          openSample={openSample}
          selectedUuid={sel?.uuid}
          query={q}
          searchQuery={search.q ?? ''}
          tab={tab}
          tabName={tabLabel[tab]}
          hasProjectAccess={hasProjectAccess}
          onSearch={(next) =>
            void goTo({
              to: '/samples',
              search: (s) => ({ ...s, q: next || undefined }),
              replace: true,
            })
          }
          onChanged={() =>
            void queryClient.invalidateQueries({
              queryKey: sampleListQueryKeys.page,
            })
          }
          onScrollLoad={onScrollLoad}
          canWrite={canWrite}
        />
        <ListFooter hidden={hidden} />
      </div>

      <SamplesOverlays
        selectedSample={sel ? recordsById.get(sel.uuid) : undefined}
        search={search}
        navigate={goTo}
        projectOptions={projectOptions}
        defaultProjectId={defaultProjectId}
        locations={locations}
        workspace={context.workspace}
        busy={create.isPending}
        onRegister={create.mutate}
        queryClient={queryClient}
      />
    </div>
  )
}

// A small selection archived, restored or moved shows at once.
const sampleBulkSpec = {
  version: (row: SampleRecordValue) => row.metadataVersion,
  archive: sampleGuess.archive,
  restore: sampleGuess.restore,
  move: sampleGuess.move,
}

function SamplesListBody({
  filter,
  page,
  visible,
  arrange,
  columns,
  bulk,
  rowSelection,
  onRowSelectionChange,
  openSample,
  selectedUuid,
  query,
  searchQuery,
  tab,
  tabName,
  hasProjectAccess,
  onSearch,
  onChanged,
  onScrollLoad,
  canWrite,
}: {
  filter: ListFilter
  page: ReturnType<typeof useSampleList>
  visible: SampleListRow[]
  arrange: ListArrange<SampleListRow>
  columns: RegistryColumn<SampleListRow>[]
  bulk: ReturnType<typeof useBulkSelection>
  rowSelection: ReturnType<typeof useRowFocus>['rowSelection']
  onRowSelectionChange: ReturnType<typeof useRowFocus>['onRowSelectionChange']
  openSample: ReturnType<typeof useOpenRow<SampleListRow>>
  selectedUuid: string | undefined
  query: string
  searchQuery: string
  tab: SampleTab
  tabName: string
  hasProjectAccess: boolean | undefined
  onSearch: (next: string) => void
  onChanged: () => void
  onScrollLoad: ReturnType<typeof useScrollLoad>
  canWrite: boolean
}) {
  const instant = useBulkInstant(sampleEntity, sampleBulkSpec)

  return (
    <>
      <ListToolbar
        q={searchQuery}
        label={t('library.samples.list.searchSamples')}
        placeholder={t('library.samples.list.searchByIdNameLocation')}
        onSearch={onSearch}
        filter={filter}
        arrange={arrange}
      />
      <RecordBulkBar
        selection={bulk}
        instant={instant}
        kind="sample"
        move="location"
        restore={tab === 'archived'}
        canWrite={canWrite}
        onChanged={onChanged}
      />
      <div
        className="min-h-0 flex-1 overflow-auto max-md:pb-20"
        onScrollCapture={onScrollLoad}
      >
        {listFailed(page) ? (
          <ListLoadError
            list={t('library.samples.list.samples').toLowerCase()}
            onRetry={() => void page.refetch()}
            retrying={page.isFetching}
          />
        ) : null}
        {page.isPending || visible.length > 0 ? (
          <RegistryGrid
            phoneRows={false}
            className="max-md:hidden"
            bulk={bulk}
            rowLabel={(s) => s.id}
            label={t('library.samples.list.samples')}
            {...arrange.grid}
            columns={columns}
            getRowId={(s) => s.uuid}
            rowSelection={rowSelection}
            onRowSelectionChange={onRowSelectionChange}
            onRowClick={openSample}
            isLoading={page.isPending}
          />
        ) : null}
        <MobileList
          label={t('library.samples.list.samples')}
          items={visible.map((s) => ({
            key: s.uuid,
            id: s.id,
            title: s.name,

            sub: factsLine([s.quantity, shortLocation(s.location, 2)]),
            status: <Status tone={s.status.tone}>{s.status.label}</Status>,
            link: {
              to: '/samples/$sampleId',
              params: { sampleId: s.uuid },
              onClick: (event: React.MouseEvent) => openSample(s, event),
            },
            selected: s.uuid === selectedUuid,
          }))}
        />
        {!page.isPending && !listFailed(page) && visible.length === 0 ? (
          <SamplesEmpty
            query={query}
            searchQuery={searchQuery}
            tab={tab}
            tabName={tabName}
            hasProjectAccess={hasProjectAccess}
          />
        ) : null}
      </div>
    </>
  )
}

type SamplesSearchValue = ReturnType<typeof Route.useSearch>

type SamplesNavigate = ReturnType<typeof Route.useNavigate>

type SampleRecordValue = Parameters<typeof SampleInspector>[0]['sample']

type ProjectNames = NonNullable<ReturnType<typeof useProjectNames>['data']>

type CurrentWorkspace = ReturnType<
  typeof Route.useRouteContext
>['context']['workspace']

type RegisterSampleInputHandler = (input: RegisterSampleInput) => void

function SamplesOverlays({
  selectedSample,
  search,
  navigate,
  projectOptions,
  defaultProjectId,
  locations,
  workspace,
  busy,
  onRegister,
  queryClient,
}: {
  selectedSample: SampleRecordValue | undefined
  search: SamplesSearchValue
  navigate: SamplesNavigate
  projectOptions: { id: string; title: string }[]
  defaultProjectId: string | undefined
  locations: readonly string[]
  workspace: CurrentWorkspace
  busy: boolean
  onRegister: RegisterSampleInputHandler
  queryClient: QueryClient
}) {
  return (
    <>
      {selectedSample ? <SampleInspector sample={selectedSample} /> : null}

      <RegisterSampleDialog
        open={Boolean(search.new)}
        busy={busy}
        projects={projectOptions}
        initialProjectId={defaultProjectId}
        locations={locations}
        canManageStorage={canManageSettings(workspace, 'storage')}
        onOpenChange={(open) => {
          if (open) return

          if (search.returnTo) {
            void navigate({ href: search.returnTo })

            return
          }

          void navigate({
            to: '/samples',
            search: (s) => ({ ...s, new: undefined }),
            replace: true,
          })
        }}
        onRegister={onRegister}
      />
      <BulkRegisterDialog
        open={Boolean(search.bulk)}
        projects={projectOptions}
        defaultProjectId={search.project}
        onOpenChange={(open) => {
          if (!open)
            void navigate({
              to: '/samples',
              search: (s) => ({ ...s, bulk: undefined }),
              replace: true,
            })
        }}
        onRegistered={() =>
          void queryClient.invalidateQueries({
            queryKey: sampleListQueryKeys.page,
          })
        }
      />
    </>
  )
}

function RegisterSampleDialog({
  open,
  busy,
  onOpenChange,
  projects,
  initialProjectId,
  locations,
  canManageStorage,
  onRegister,
}: {
  open: boolean
  busy: boolean

  initialProjectId?: string
  locations: readonly string[]
  canManageStorage?: boolean
  projects: { id: string; title: string }[]
  onOpenChange: (open: boolean) => void
  onRegister: (input: {
    projectId: string | null
    title: string
    sampleType?: string
    quantity?: string
    quantityUnit?: string
    place?: PlaceChoice | null
    customFields?: ModelFieldRecordValues['customFields']
    typeKey?: string | null
    typeFields?: ModelFieldRecordValues['customFields']
  }) => void
}) {
  const addedFields = useAddedFieldDraft('sample')
  const [tried, setTried] = useState(false)
  const [chosenProjectId, setProjectId] = useState(initialProjectId ?? '')

  const projectId =
    chosenProjectId || soleProjectId(projects.map((p) => p.id)) || ''

  const [lastProjectId, setLastProjectId] = useState(initialProjectId)

  if (initialProjectId !== lastProjectId) {
    setLastProjectId(initialProjectId)

    if (initialProjectId) setProjectId((current) => current || initialProjectId)
  }

  const [title, setTitle] = useState('')
  const [sampleType, setSampleType] = useState('')
  const [quantity, setQuantity] = useState('')
  const [quantityUnit, setQuantityUnit] = useState('mL')

  const quantityProblem =
    quantity.trim() !== '' &&
    (!Number.isFinite(Number(quantity)) || Number(quantity) < 0)
      ? t('library.samples.list.enterAnAmountOfZero')
      : undefined

  const [place, setPlace] = useState<PlaceChoice | null>(null)

  const fillFields = [
    { key: 'name', label: t('library.samples.list.name') },
    { key: 'type', label: t('library.samples.list.type') },
    {
      key: 'quantity',
      label: t('library.samples.list.quantity'),
      hint: t('library.fill.hintNumber'),
    },
    {
      key: 'unit',
      label: t('library.samples.list.unit'),
      hint: t('library.fill.hintSampleUnit'),
    },
    ...addedFillFields(addedFields.fields),
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(520px,calc(100vw-32px))]">
        <DialogHeader title={t('library.samples.list.registerSample')} />
        <DialogBody>
          <FillFromText
            fields={fillFields}
            onFill={(values) => {
              if (values.name) setTitle(values.name)

              if (values.type) setSampleType(values.type)

              if (values.quantity && Number.isFinite(Number(values.quantity)))
                setQuantity(values.quantity)

              if (
                values.unit &&
                ['mL', 'µL', 'mg', 'µg', 'vial'].includes(values.unit)
              )
                setQuantityUnit(values.unit)

              for (const [key, value] of Object.entries(values)) {
                if (key.startsWith('field:'))
                  addedFields.setValue(key.slice(6), value)
              }
            }}
          />
          <Field label={t('library.samples.list.project')}>
            <PickerSelect
              noun="project"
              value={projectId}
              onChange={(id) => setProjectId(id)}
              options={projects.map((p) => projectOption(p))}
              clearLabel={t('library.samples.list.noProject')}
            />
          </Field>
          <Field label={t('library.samples.list.name')} required>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />
          </Field>
          <Field label={t('library.samples.list.type')}>
            <Input
              value={sampleType}
              onChange={(e) => setSampleType(e.target.value)}
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field
              label={t('library.samples.list.quantity')}
              error={quantityProblem}
            >
              <Input
                type="number"
                min={0}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
              />
            </Field>
            <Field label={t('library.samples.list.unit')}>
              <Select
                value={quantityUnit}
                onChange={(e) => setQuantityUnit(e.target.value)}
              >
                {['mL', 'µL', 'mg', 'µg', 'vial'].map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="flex flex-col gap-1 text-label">
            <span className="font-medium text-fg">
              {t('library.samples.list.storageLocation')}
            </span>
            <PlaceField
              value={place}
              onChange={setPlace}
              title={t('library.samples.placeField.pickerTitleNew')}
              canManageStorage={canManageStorage}
              textLocations={locations}
            />
          </div>
          <AddedFieldsFormSection
            draft={addedFields}
            showErrors={tried}
            projectId={projectId || null}
          />
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button />}>
            {t('common.actions.cancel')}
          </DialogClose>
          <Button
            variant="primary"
            disabled={busy || !title.trim()}
            onClick={() => {
              setTried(true)

              if (!addedFields.valid || quantityProblem) return
              onRegister({
                projectId: projectId || null,
                title: title.trim(),
                sampleType: sampleType || undefined,
                quantity: quantity || undefined,
                quantityUnit,
                place,
                customFields: addedFields.rootPayload(),
                typeKey: addedFields.typeKey,
                typeFields: addedFields.payload(),
              })
            }}
          >
            {busy
              ? t('library.samples.list.registering')
              : t('library.samples.list.registerSample')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
