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
  useRouterState,
} from '@tanstack/react-router'

import { Status } from '#/components/ui/status'
import { EmptyState } from '#/components/ui/empty-state'
import { Button } from '#/components/ui/button'
import { useOpenRow } from '#/components/workspace/workspace-navigation'
import {
  ListFooter,
  ListHeader,
  ListToolbar,
  MobileList,
  footerCount,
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
import { notebookDataClient } from '#/lib/notebook-data'
import { returnLabel } from '#/lib/return-to'
import { countOf } from '#/lib/plural'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { useListView } from '#/lib/list-views'
import { useListArrange } from '#/components/inventory/list-arrange'
import type { ListArrange } from '#/components/inventory/list-arrange'
import { z } from 'zod'
import type { ExternalToast } from 'sonner'

import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'

const tabs = ['all', 'published', 'drafts', 'retired'] as const

type ModelTab = (typeof tabs)[number]

/** The views offered. Published held the same models as All, so it is not a
 * tab; an old link that names it still works and shows its tab. */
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

/**
 * Why a role that cannot create is told so rather than shown the control:
 * `api.create_dataset_schema_definition` requires `schema.edit`, which
 * `api.has_capability` grants to owner/admin/steward only.
 */
const CREATE_DENIED_REASON = t(
  'library.models.list.yourWorkspaceRoleCannotCreate',
)

/** UI port (roadmap-4/ui-app3): the Models board on the canonical dataset
 * schema registry. A model is a schema definition; its fields and versions are
 * its own child routes. */
/** The board's filters, as the URL carries them. */
interface ModelsSearch {
  q?: string
  tab?: ModelTab
  selected?: string
  create?: true
  returnTo?: string
  filter?: FilterParam
}

/** A page that needs a model sends the person here to make one (`create`)
 * and says where to come back to (`returnTo`). A URL that names none of them
 * usable reads as an unfiltered board. */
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
  validateSearch: (
    // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- TanStack Router hands validateSearch the raw URL values as Record<string, unknown>; modelsSearchSchema decodes every key this route reads.
    search: Record<string, unknown>,
  ): ModelsSearch => modelsSearchSchema.parse(search),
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
  const isIndex = useRouterState({
    select: (state) => state.location.pathname === '/models',
  })

  return isIndex ? <ModelsList /> : <Outlet />
}

function inTab(model: ModelRow, tab: ModelTab): boolean {
  if (tab === 'all') return true

  if (tab === 'published')
    return model.lifecycle === 'active' || model.lifecycle === 'published'

  if (tab === 'drafts') return model.lifecycle === 'draft'

  return model.lifecycle === 'retired'
}

/**
 * The version whose fields/datasets the board reports: the published version
 * when one exists, else the newest (marked as the draft it is), so the label
 * and the counts cannot describe different versions.
 */
function modelVersionLabel(model: ModelRow): string {
  if (model.kind === 'builtin') return '—'
  const version = model.publishedVersion ?? model.latestVersion

  if (!version) return '—'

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

/**
 * Who owns a model, or an em dash for a builtin that has no owner.
 */
function modelOwnerName(
  id: string | null,
  names: Map<string, string> | undefined,
): string {
  return id ? (names?.get(id) ?? '—') : '—'
}

/** The board's columns: identity, kind, version, size and status. */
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
        // One ID column: the model's own ID, or for a built-in the pattern its
        // records are numbered by, rather than a second column half of dashes.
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

/** The header's New model control, or why the person cannot make one. */
function ModelsCreateActions({
  canCreate,
  returnTo,
  onOpen,
}: {
  canCreate: boolean
  returnTo: string | undefined
  onOpen: () => void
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
      <Button variant="primary" icon="plus" onClick={onOpen}>
        {t('library.models.list.newModel')}
      </Button>
    </>
  )
}

/** The board's rows: the table, the phone list and the empty state. */
function ModelsListBody({
  isPending,
  visible,
  columns,
  grid,
  rowSelection,
  onRowSelectionChange,
  openModel,
  q,
  searchQuery,
  tab,
  ownerName,
}: {
  isPending: boolean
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
  ownerName: (id: string | null) => string
}) {
  return (
    <div className="min-h-0 flex-1 overflow-auto max-md:pb-20">
      {isPending || visible.length > 0 ? (
        <RegistryGrid
          className="max-md:hidden"
          label={t('library.models.list.models')}
          {...grid}
          columns={columns}
          getRowId={(m) => m.id}
          rowSelection={rowSelection}
          onRowSelectionChange={onRowSelectionChange}
          onRowClick={openModel}
          isLoading={isPending}
        />
      ) : null}
      <MobileList
        label={t('library.models.list.models')}
        items={visible.map((m) => {
          const status = modelStatus(m.lifecycle)

          return {
            key: m.id,
            id: `${m.display_id ?? m.key} · ${modelVersionLabel(m)}`,
            title: m.name,
            sub: `${captureLabel(m)} · ${countOf(m.fieldCount, 'field')} · ${usedByLabel(m)}${m.kind === 'builtin' ? '' : ` · ${ownerName(m.created_by_user_id)}`}`,
            status: <Status tone={status.tone}>{status.label}</Status>,
            link: {
              to: '/models/$modelId',
              params: { modelId: m.id },
              onClick: (event: React.MouseEvent) => openModel(m, event),
            },
          }
        })}
      />
      {!isPending && visible.length === 0 ? (
        <div role="status" className="flex justify-center px-6">
          <EmptyState
            icon={q ? 'search' : 'table'}
            className="items-center py-14 text-center"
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
            description={t('library.models.list.searchLooksAtModelKeys')}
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
      ) : null}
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

  const ownerName = (id: string | null) => modelOwnerName(id, members.data)

  const tab: ModelTab = search.tab ?? 'all'
  const [selected, setSelected] = useState<string | null>(null)
  const view = useListView('models')
  const { context } = Route.useRouteContext()
  const queryClient = useQueryClient()
  const workspaceId = context.workspace?.id ?? null
  // `api.create_dataset_schema_definition` requires schema.edit
  // (`api.require_capability`): the board offers the control only to a role
  // that holds it, and states why when it does not.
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
            p_identifier_prefix: input.identifierPrefix,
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
            // so it is one of the app's own routes; TanStack's route union
            // cannot name a path computed from URL state.
            void navigate({
              to: returnWithContext(back, { model: created.routeId }) as never,
            })
          },
        }

      toast(
        t('library.models.list.modelCreated', { name: input.name }),
        toastOptions,
      )
      // A new definition is a draft, so it belongs to the All tab whatever tab
      // the board is on: show it there and select its row.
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
  const arrange = useListArrange({ rows: visible, columns, view })

  const { rowSelection, onRowSelectionChange } = useRowFocus(
    sel?.id ?? null,
    setSelected,
  )

  return (
    <div className="flex min-w-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListHeader
          title={t('library.models.list.models')}
          total={query.isPending ? undefined : rows.length}
          actions={
            <ModelsCreateActions
              canCreate={canCreate}
              returnTo={search.returnTo}
              onOpen={() => {
                create.reset()
                setCreateOpen(true)
              }}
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
                count: query.isPending ? undefined : counts.get(item),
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
          isPending={query.isPending}
          visible={visible}
          columns={columns}
          grid={arrange.grid}
          rowSelection={rowSelection}
          onRowSelectionChange={onRowSelectionChange}
          openModel={openModel}
          q={q}
          searchQuery={search.q}
          tab={tab}
          ownerName={ownerName}
        />
        <ListFooter
          loading={query.isPending}
          right={sel ? '1 selected' : undefined}
        >
          {footerCount({
            shown: visible.length,
            total: counts.get(tab) ?? 0,
            one: 'model',
            tab: tabLabel[tab],
            query: q ? search.q : undefined,
          })}
        </ListFooter>
      </div>

      <ModelCreateDialog
        open={createOpen}
        onOpenChange={(next) => {
          setCreateOpen(next)

          // A refusal belongs to the attempt that earned it; reopening starts
          // from a clean slate rather than showing the last refusal forever.
          if (next) create.reset()
        }}
        onCreate={(input) => create.mutate(input)}
        creating={create.isPending}
        error={describeModelCreateError(create.error)}
      />
    </div>
  )
}
