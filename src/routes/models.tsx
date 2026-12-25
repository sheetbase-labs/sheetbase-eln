import { useSectionListShown } from '#/lib/use-section-list-shown'
import { usePageCreate } from '#/components/shell/page-create'
import { filterParamSchema } from '#/lib/list-filter'
import type { FilterParam } from '#/lib/search-filter'
import { useColumnFilter } from '#/components/inventory/column-filter'
import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Link,
  Outlet,
  createFileRoute,
  redirect,
  useNavigate,
} from '@tanstack/react-router'

import { UnlessFailed } from '#/components/ui/list-load-error'
import { Status } from '#/components/ui/status'
import { EmptyState } from '#/components/ui/empty-state'
import { Button } from '#/components/ui/button'
import { useOpenRow } from '#/components/workspace/workspace-navigation'
import {
  ListFooter,
  ListHeader,
  ListToolbar,
  hiddenCount,
  sortByName,
} from '#/components/inventory/list'
import {
  RegistryGrid,
  rightAligned,
  useRowFocus,
} from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { Tabs } from '#/components/ui/tabs'
import {
  modelStatus,
  modelsQueryKeys,
  useModels,
} from '#/components/models/models-data'
import type { ModelRow } from '#/components/models/models-data'
import { ModelCreateDialog } from '#/components/models/model-create-dialog'
import { describeModelCreateError } from '#/components/models/model-create-validation'
import type { ModelCreateInput } from '#/components/models/model-create-validation'
import { useWorkspaceMemberNames } from '#/components/projects/project-data'
import { toast } from '#/components/ui/sonner'
import { hasCapability } from '#/lib/capability'
import { createDatasetSchemaDefinition } from '#/lib/dataset-schema-definition-rpc'
import { returnWithContext, safeReturnTo } from '#/lib/create-context-search'
import { returnLabel } from '#/lib/return-to'
import { countOf } from '#/lib/plural'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { useListView } from '#/lib/list-views'
import { notebookDataClient } from '#/lib/notebook-data'
import { useListArrange } from '#/components/inventory/list-arrange'
import type { ListArrange } from '#/components/inventory/list-arrange'
import { z } from 'zod'
import type { ExternalToast } from 'sonner'

import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'

const tabs = ['all', 'published', 'drafts', 'retired'] as const

type ModelTab = (typeof tabs)[number]

const STRIP_TABS = [
  'all',
  'drafts',
  'retired',
] as const satisfies readonly ModelTab[]

const tabLabel: Record<ModelTab, string> = {
  all: t('library.models.list.all'),
  published: t('library.models.list.published'),
  drafts: t('library.models.list.drafts'),
  retired: t('library.models.list.retired'),
}

const CREATE_DENIED_REASON = t(
  'library.models.list.yourWorkspaceRoleCannotCreate',
)

interface ModelsSearch {
  q?: string
  tab?: ModelTab
  selected?: string
  create?: true
  returnTo?: string
  filter?: FilterParam
}

const modelsSearchSchema = z.object({
  filter: filterParamSchema,
  create: z
    .union([z.literal(true), z.literal('true')])
    .transform(() => true as const)
    .optional()
    .catch(undefined),
  returnTo: z
    .unknown()
    .transform((value) => safeReturnTo(value))
    .optional()
    .catch(undefined),
  q: z.string().optional().catch(undefined),
  selected: z.string().optional().catch(undefined),
  tab: z.enum(tabs).optional().catch(undefined),
})

export const Route = createFileRoute('/models')({
  validateSearch: (search): ModelsSearch => modelsSearchSchema.parse(search),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    return { context }
  },
  component: ModelsRoute,
})

function ModelsRoute() {
  const isIndex = useSectionListShown()

  return isIndex ? <ModelsList /> : <Outlet />
}

function inTab(model: ModelRow, tab: ModelTab): boolean {
  if (tab === 'all') return true

  if (tab === 'published')
    return model.lifecycle === 'active' || model.lifecycle === 'published'

  if (tab === 'drafts') return model.lifecycle === 'draft'

  return model.lifecycle === 'retired'
}

function modelVersionLabel(model: ModelRow): string {
  if (model.kind === 'builtin') return '—'
  const version = model.publishedVersion ?? model.latestVersion

  // Status is hidden until someone asks for it, so the version says so when a
  // model isn't in use.
  if (!version)
    return model.lifecycle === 'draft' ? t('library.models.list.draft') : '—'

  return version.lifecycle === 'published' || version.lifecycle === 'active'
    ? `v${version.version}`
    : `v${version.version} ${version.lifecycle}`
}

function captureLabel(model: ModelRow): string {
  if (model.kind === 'builtin')
    return t('library.models.list.builtInRecordType')

  if (model.parentName)
    return t('library.models.list.subtypeOf', { parentName: model.parentName })

  return model.kind === 'record'
    ? t('library.models.list.recordType')
    : t('library.models.list.measurementTable')
}

function usedByLabel(model: ModelRow): string {
  if (model.kind === 'builtin')
    return countOf(model.recordCount ?? 0, model.name.toLowerCase())

  return model.kind === 'record'
    ? countOf(model.recordCount ?? 0, model.objectNoun ?? 'record')
    : countOf(model.datasetCount, 'dataset')
}

function modelOwnerName(
  id: string | null,
  names: Map<string, string> | undefined,
): string {
  return id ? (names?.get(id) ?? '—') : '—'
}

function useModelColumns(
  memberNames: Map<string, string> | undefined,
  openModel: (row: ModelRow, event?: React.MouseEvent) => void,
): RegistryColumn<ModelRow>[] {
  return useMemo<RegistryColumn<ModelRow>[]>(
    () => [
      {
        id: 'identifier',
        header: t('library.models.list.id'),
        accessorFn: (m) => m.display_id ?? m.idPattern ?? m.key,
        enableHiding: false,

        cell: ({ row }) =>
          row.original.display_id ? (
            <span className="mono">{row.original.display_id}</span>
          ) : (
            <span className="mono text-fg-muted">
              {row.original.idPattern ?? '—'}
            </span>
          ),
      },
      {
        id: 'name',
        header: t('library.models.list.name'),
        accessorFn: (m) => m.name,
        size: 200,
        meta: { grow: true },
        cell: ({ row }) => (
          <Link
            to="/models/$modelId"
            params={{ modelId: row.original.id }}
            onClick={(event) => openModel(row.original, event)}
            className={row.getIsSelected() ? 'font-medium' : undefined}
          >
            {row.original.name}
          </Link>
        ),
      },
      {
        id: 'kind',
        header: t('library.models.list.captureStructure'),
        accessorFn: (m) => captureLabel(m),
        cell: ({ row }) => captureLabel(row.original),
      },
      {
        id: 'datasets',
        header: t('library.models.list.usedBy'),
        accessorFn: (m) =>
          m.kind === 'dataset' ? m.datasetCount : (m.recordCount ?? 0),
        meta: {
          ...rightAligned<ModelRow>().meta,
          exportValue: (m: ModelRow) => usedByLabel(m),
        },
        cell: ({ row }) => (
          <span
            className={
              (row.original.kind === 'dataset'
                ? row.original.datasetCount
                : (row.original.recordCount ?? 0)) === 0
                ? 'text-fg-muted'
                : undefined
            }
          >
            {usedByLabel(row.original)}
          </span>
        ),
      },
      {
        id: 'version',
        header: t('library.models.list.version'),
        accessorFn: (m) => modelVersionLabel(m),
        meta: rightAligned<ModelRow>().meta,
        cell: ({ row }) => modelVersionLabel(row.original),
      },
      {
        id: 'fields',
        header: t('library.models.list.fields'),
        accessorFn: (m) => m.fieldCount,
        meta: rightAligned<ModelRow>().meta,
      },
      {
        id: 'status',
        header: t('library.models.list.status'),
        accessorFn: (m) => modelStatus(m.lifecycle).label,
        cell: ({ row }) => {
          const status = modelStatus(row.original.lifecycle)

          return <Status tone={status.tone}>{status.label}</Status>
        },
      },
      {
        id: 'owner',
        header: t('library.models.list.owner'),
        accessorFn: (m) =>
          m.kind === 'builtin'
            ? t('library.models.list.sheetbase')
            : modelOwnerName(m.created_by_user_id, memberNames),
        meta: { cellClassName: 'text-fg-muted' },
        cell: ({ row }) =>
          row.original.kind === 'builtin'
            ? t('library.models.list.sheetbase')
            : modelOwnerName(row.original.created_by_user_id, memberNames),
      },
      {
        id: 'updated',
        header: t('library.models.list.updated'),
        accessorFn: (m) => m.updated_at,
        meta: {
          ...rightAligned<ModelRow>().meta,
          cellClassName: 'text-right text-fg-muted',
        },
        cell: ({ row }) => formatDate(row.original.updated_at),
      },
    ],
    [memberNames, openModel],
  )
}

function ModelsCreateActions({
  canCreate,
  returnTo,
}: {
  canCreate: boolean
  returnTo: string | undefined
}) {
  if (!canCreate)
    return (
      <p className="m-0 max-w-[320px] text-label text-fg-muted">
        {CREATE_DENIED_REASON}
      </p>
    )

  return (
    <>
      {returnTo ? (
        <Button nativeButton={false} render={<Link to={returnTo} />}>
          {returnLabel(returnTo)}
        </Button>
      ) : null}
    </>
  )
}

function ModelsEmpty({
  q,
  searchQuery,
  tab,
}: {
  q: string
  searchQuery: string | undefined
  tab: ModelTab
}) {
  return (
    <div role="status" className="flex justify-center px-6">
      <EmptyState
        icon={q ? 'search' : 'table'}
        title={
          q
            ? t('library.models.list.noModelsMatch', {
                q: searchQuery ?? '',
              })
            : tab === 'all'
              ? t('library.models.list.noModelsYet')
              : t('library.models.list.noModelsIn', {
                  tab: tabLabel[tab],
                })
        }
        description={
          q ? t('library.models.list.searchLooksAtModelKeys') : undefined
        }
        action={
          q ? (
            <Button
              nativeButton={false}
              render={<Link to="/models" search={{ tab }} />}
            >
              {t('library.models.list.clearSearch')}
            </Button>
          ) : undefined
        }
      />
    </div>
  )
}

function ModelsListBody({
  query,
  visible,
  columns,
  grid,
  rowSelection,
  onRowSelectionChange,
  openModel,
  q,
  searchQuery,
  tab,
}: {
  query: ReturnType<typeof useModels>
  visible: ModelRow[]
  columns: RegistryColumn<ModelRow>[]
  grid: ListArrange<ModelRow>['grid']
  rowSelection: React.ComponentProps<
    typeof RegistryGrid<ModelRow>
  >['rowSelection']
  onRowSelectionChange: React.ComponentProps<
    typeof RegistryGrid<ModelRow>
  >['onRowSelectionChange']
  openModel: (row: ModelRow, event?: React.MouseEvent) => void
  q: string
  searchQuery: string | undefined
  tab: ModelTab
}) {
  const { isPending } = query

  return (
    <div className="min-h-0 flex-1 overflow-auto max-md:pb-20">
      <UnlessFailed query={query} list={t('common.lists.models')}>
        {isPending || visible.length > 0 ? (
          <RegistryGrid
            label={t('library.models.list.models')}
            {...grid}
            phoneRows
            columns={columns}
            getRowId={(m) => m.id}
            rowSelection={rowSelection}
            onRowSelectionChange={onRowSelectionChange}
            onRowClick={openModel}
            isLoading={isPending}
          />
        ) : null}
        {query.isSuccess && visible.length === 0 ? (
          <ModelsEmpty q={q} searchQuery={searchQuery} tab={tab} />
        ) : null}
      </UnlessFailed>
    </div>
  )
}

function ModelsList() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })

  const openModel = useOpenRow<ModelRow>(
    navigate,
    (row) => `/models/${encodeURIComponent(row.id)}`,
    (row) => row.name,
  )

  const query = useModels()
  const rows = useMemo(() => query.data ?? [], [query.data])
  const members = useWorkspaceMemberNames()

  const tab: ModelTab = search.tab ?? 'all'
  const [selected, setSelected] = useState<string | null>(null)
  const view = useListView('models', notebookDataClient, ['status', 'owner'])
  const { context } = Route.useRouteContext()
  const queryClient = useQueryClient()
  const workspaceId = context.workspace?.id ?? null

  const canCreate = hasCapability(context.workspace?.role, 'schema.edit')

  const [createOpen, setCreateOpen] = useState(
    () => search.create === true && canCreate,
  )

  const create = useMutation({
    mutationFn: async (input: ModelCreateInput) => {
      if (!workspaceId)
        throw new Error(t('library.models.list.noActiveWorkspace'))

      if (input.kind === 'record') {
        const created = await notebookDataClient.rpc<{ key: string }>(
          'create_workspace_model',
          {
            p_workspace_id: workspaceId,
            p_key: input.key,
            p_name: input.name,
            p_identifier_prefix: input.identifierPrefix ?? null,
            p_description: input.description,
          },
        )

        return { routeId: created.key }
      }

      const created = await createDatasetSchemaDefinition(notebookDataClient, {
        workspaceId,
        key: input.key,
        name: input.name,
        description: input.description,
      })

      return { routeId: created.schema_definition_id }
    },
    onSuccess: (created, input) => {
      setCreateOpen(false)
      const back = search.returnTo
      void queryClient.invalidateQueries({ queryKey: modelsQueryKeys.list })

      const toastOptions: ExternalToast = {
        description:
          input.kind === 'record'
            ? t('library.models.list.recordTypeCreatedOpenVersions')
            : t('library.models.list.v1IsADraftAdd'),
      }

      if (back)
        toastOptions.action = {
          label: returnLabel(back),
          onClick: () => {
            // SAFETY: `safeReturnTo` accepted this path when the URL was read,

            void navigate({
              to: returnWithContext(back, { model: created.routeId }) as never,
            })
          },
        }

      toast(
        t('library.models.list.modelCreated', { name: input.name }),
        toastOptions,
      )

      void navigate({
        to: '/models',
        search: (s) => ({
          ...s,
          tab: undefined,
          create: undefined,
          selected: created.routeId,
        }),
        replace: true,
      })
    },
  })

  usePageCreate(
    'model',
    () => {
      create.reset()
      setCreateOpen(true)
    },
    canCreate,
  )

  const counts = useMemo(() => {
    const next = new Map<ModelTab, number>()

    for (const item of tabs)
      next.set(item, rows.filter((m) => inTab(m, item)).length)

    return next
  }, [rows])

  const q = (search.q ?? '').trim().toLowerCase()

  const columns = useModelColumns(members.data, openModel)

  const inTabRows = useMemo(
    () =>
      rows
        .filter((m) => inTab(m, tab))
        .filter((m) => !q || `${m.key} ${m.name}`.toLowerCase().includes(q)),
    [rows, tab, q],
  )

  const { filter, rows: filtered } = useColumnFilter(columns, inTabRows, rows)

  const visible = sortByName(
    filtered,
    'Name',
    (m) => m.name,
    (m) => m.display_id ?? m.key,
  )

  const sel = visible.find((m) => m.id === (selected ?? search.selected))

  const arrange = useListArrange({
    rows: visible,
    columns,
    view,
    defaultGroup: 'kind',
  })

  const { rowSelection, onRowSelectionChange } = useRowFocus(
    sel?.id ?? null,
    setSelected,
  )

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListHeader
          title={t('library.models.list.models')}
          actions={
            <ModelsCreateActions
              canCreate={canCreate}
              returnTo={search.returnTo}
            />
          }
          tabs={
            <Tabs
              mode="url"
              label={t('library.models.list.modelLists')}
              keepFilter
              value={tab}
              items={(STRIP_TABS.some((item) => item === tab)
                ? STRIP_TABS
                : [...STRIP_TABS, tab]
              ).map((item) => ({
                key: item,
                label: tabLabel[item],
                count: query.data === undefined ? undefined : counts.get(item),
                link: {
                  to: '/models',
                  search: {
                    tab: item === 'all' ? undefined : item,
                    q: search.q,
                  },
                },
              }))}
            />
          }
        />
        <ListToolbar
          q={search.q}
          label={t('library.models.list.searchModels')}
          placeholder={t('library.models.list.searchModelsByKeyOr')}
          onSearch={(next) =>
            void navigate({
              to: '/models',
              search: (s) => ({ ...s, q: next || undefined }),
              replace: true,
            })
          }
          filter={filter}
          arrange={arrange}
        />
        <ModelsListBody
          query={query}
          visible={visible}
          columns={columns}
          grid={arrange.grid}
          rowSelection={rowSelection}
          onRowSelectionChange={onRowSelectionChange}
          openModel={openModel}
          q={q}
          searchQuery={search.q}
          tab={tab}
        />
        <ListFooter hidden={hiddenCount(counts.get(tab), visible.length)} />
      </div>

      <ModelCreateDialog
        open={createOpen}
        onOpenChange={(next) => {
          setCreateOpen(next)

          if (next) create.reset()
        }}
        onCreate={(input) => create.mutate(input)}
        creating={create.isPending}
        error={describeModelCreateError(create.error)}
      />
    </div>
  )
}
