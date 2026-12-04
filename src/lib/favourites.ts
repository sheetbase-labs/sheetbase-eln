import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'

import type { DataClient } from './data-client'
import { notebookDataClient } from './notebook-data'
import type { ProjectWire } from './notebook-data'
import {
  datasetPath,
  notebookTemplatePath,
  objectPath,
  projectPath,
  recordDestination,
  sheetPath,
} from './navigation'
import type { RecentObjectKind } from './recents'
import { listByIds } from '#/lib/chunk-ids'
import { requestShellRefresh } from '#/lib/shell-refresh'

export type FavouriteObjectKind =
  RecentObjectKind | 'instrument' | 'pipeline' | 'analysis_view'

interface NamedLabelWire {
  id: string
  name: string
  display_id: string | null
}

const NAMED_KINDS = new Map([
  ['instrument', 'instruments'],
  ['pipeline', 'pipeline_definitions'],
  ['analysis_view', 'analysis_views'],
] as const)

export interface FavouriteWire {
  user_id: string
  object_kind: FavouriteObjectKind
  object_id: string
  created_at: string
}

export interface Favourite {
  kind: FavouriteObjectKind
  id: string
  createdAt: string
}

export interface FavouriteItem {
  kind: FavouriteObjectKind
  id: string
  label: string

  identifier: string | null
  destination: string
  createdAt: string

  status?: string | null
}

export const favouritesQueryKeys = {
  list: () => ['favourites', 'list'] as const,

  items: () => ['favourites', 'items'] as const,
}

export const FAVOURITES_LIMIT = 12

const FAVOURITES_FETCH_LIMIT = 200

const FAVOURITES_RESOLVE_WINDOW = 40

export function orderFavourites(
  favourites: Favourite[],
  limit = FAVOURITES_FETCH_LIMIT,
): Favourite[] {
  const sorted = [...favourites].sort((a, b) => {
    const diff = Date.parse(b.createdAt) - Date.parse(a.createdAt)

    if (diff !== 0) return diff

    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1

    return a.id < b.id ? -1 : 1
  })

  return sorted.slice(0, limit)
}

export function applyFavouriteChange(
  favourites: Favourite[],
  kind: FavouriteObjectKind,
  objectId: string,
  favourite: boolean,
): Favourite[] {
  const without = favourites.filter(
    (f) => !(f.kind === kind && f.id === objectId),
  )

  if (!favourite) return without
  const existing = favourites.find((f) => f.kind === kind && f.id === objectId)

  return [
    {
      kind,
      id: objectId,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
    },
    ...without,
  ]
}

export function toFavourite(row: FavouriteWire): Favourite {
  return {
    kind: row.object_kind,
    id: row.object_id,
    createdAt: row.created_at,
  }
}

export function fetchFavourites(
  client: DataClient = notebookDataClient,
): Promise<Favourite[]> {
  return client
    .list<FavouriteWire>(
      'user_favourites',
      `?order=created_at.desc&limit=${FAVOURITES_FETCH_LIMIT}&select=user_id,object_kind,object_id,created_at`,
    )
    .then((rows) => orderFavourites(rows.map(toFavourite)))
}

export function setFavourite(
  client: DataClient,
  kind: FavouriteObjectKind,
  objectId: string,
  favourite: boolean,
): Promise<string | null> {
  return client
    .rpc<string | { created_at?: string } | null>('set_record_favourite', {
      p_object_kind: kind,
      p_object_id: objectId,
      p_favourite: favourite,
    })
    .then((row) => {
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Dispatch the declared native scalar-or-object RPC union without parsing or restricting the created_at fallback.
      if (typeof row === 'string') return row

      return row?.created_at ?? null
    })
}

interface RecordLabelWire {
  id: string
  kind: string
  identifier: string
  title: string
  archived_at: string | null
  deleted_at: string | null
}

interface DatasetLabelWire {
  id: string
  name: string
  lifecycle: string
}

interface SheetLabelWire {
  id: string
  name: string
  lifecycle: string
}

interface TemplateLabelWire {
  id: string
  key: string
  name: string
  lifecycle: string
}

export async function resolveFavouriteItems(
  client: DataClient,
  favourites: Favourite[],
): Promise<FavouriteItem[]> {
  if (favourites.length === 0) return []

  const idsByKind = new Map<FavouriteObjectKind, string[]>()

  for (const favourite of favourites) {
    const ids = idsByKind.get(favourite.kind) ?? []
    ids.push(favourite.id)
    idsByKind.set(favourite.kind, ids)
  }

  const [
    recordRows,
    datasetRows,
    sheetRows,
    projectRows,
    templateRows,
    namedRows,
  ] = await Promise.all([
    idsByKind.has('record')
      ? listByIds(idsByKind.get('record')!, (inList) =>
          client.list<RecordLabelWire>(
            'records',
            `?id=in.(${inList})&select=id,kind,identifier,title,archived_at,deleted_at`,
          ),
        )
      : Promise.resolve([]),
    idsByKind.has('dataset')
      ? listByIds(idsByKind.get('dataset')!, (inList) =>
          client.list<DatasetLabelWire>(
            'datasets',
            `?id=in.(${inList})&select=id,name,lifecycle`,
          ),
        )
      : Promise.resolve([]),
    idsByKind.has('sheet')
      ? listByIds(idsByKind.get('sheet')!, (inList) =>
          client.list<SheetLabelWire>(
            'sheet_instances',
            `?id=in.(${inList})&select=id,name,lifecycle`,
          ),
        )
      : Promise.resolve([]),
    idsByKind.has('project')
      ? listByIds(idsByKind.get('project')!, (inList) =>
          client.list<ProjectWire>(
            'projects',
            `?id=in.(${inList})&select=id,key,title,status,archived_at`,
          ),
        )
      : Promise.resolve([]),
    idsByKind.has('notebook_template')
      ? listByIds(idsByKind.get('notebook_template')!, (inList) =>
          client.list<TemplateLabelWire>(
            'notebook_templates',
            `?id=in.(${inList})&select=id,key,name,lifecycle`,
          ),
        )
      : Promise.resolve([]),
    Promise.all(
      Array.from(
        NAMED_KINDS,
        async ([kind, table]): Promise<[string, NamedLabelWire][]> => {
          const ids = idsByKind.get(kind)

          if (!ids) return []

          const rows = await listByIds(ids, (inList) =>
            client.list<NamedLabelWire>(
              table,
              `?id=in.(${inList})&select=id,name,display_id`,
            ),
          )

          return rows.map((row): [string, NamedLabelWire] => [
            `${kind}:${row.id}`,
            row,
          ])
        },
      ),
    ),
  ])

  const namedByKey = new Map(namedRows.flat())

  const recordById = new Map(
    recordRows.map((r) => [
      r.id,
      {
        kind: r.kind,
        identifier: r.identifier,
        title: r.title,
        openable: r.deleted_at === null && r.archived_at === null,
      },
    ]),
  )

  const datasetById = new Map(
    datasetRows.map((d) => [
      d.id,
      { name: d.name, openable: d.lifecycle === 'active' },
    ]),
  )

  const sheetById = new Map(
    sheetRows.map((s) => [
      s.id,
      { name: s.name, openable: s.lifecycle === 'active' },
    ]),
  )

  const templateById = new Map(
    templateRows.map((t) => [
      t.id,
      { key: t.key, name: t.name, openable: t.lifecycle === 'active' },
    ]),
  )

  const projectById = new Map(
    projectRows.map((p) => [
      p.id,
      {
        key: p.key,
        title: p.title,
        status: p.status,
        openable: p.archived_at === null,
      },
    ]),
  )

  const resolved: FavouriteItem[] = []

  for (const favourite of favourites) {
    switch (favourite.kind) {
      case 'record': {
        const record = recordById.get(favourite.id)

        if (!record || !record.openable) break
        resolved.push({
          ...favourite,
          label: record.title,
          identifier: record.identifier,
          destination: recordDestination(record.kind, favourite.id),
        })
        break
      }

      case 'dataset': {
        const dataset = datasetById.get(favourite.id)

        if (!dataset || !dataset.openable) break
        resolved.push({
          ...favourite,
          label: dataset.name,
          identifier: null,
          destination: datasetPath(favourite.id),
        })
        break
      }

      case 'sheet': {
        const sheet = sheetById.get(favourite.id)

        if (!sheet || !sheet.openable) break
        resolved.push({
          ...favourite,
          label: sheet.name,
          identifier: null,
          destination: sheetPath(favourite.id),
        })
        break
      }

      case 'project': {
        const project = projectById.get(favourite.id)

        if (!project || !project.openable) break
        resolved.push({
          ...favourite,
          label: project.title,
          identifier: project.key,
          destination: projectPath(favourite.id),
          status: project.status,
        })
        break
      }

      case 'instrument':
      case 'pipeline':
      case 'analysis_view': {
        const named = namedByKey.get(`${favourite.kind}:${favourite.id}`)

        const destination = objectPath(
          favourite.kind === 'analysis_view' ? 'analysis' : favourite.kind,
          favourite.id,
        )

        if (!named || !destination) break
        resolved.push({
          ...favourite,
          label: named.name,
          identifier: named.display_id,
          destination,
        })
        break
      }

      case 'notebook_template': {
        const template = templateById.get(favourite.id)

        if (!template || !template.openable) break
        resolved.push({
          ...favourite,
          label: template.name,
          identifier: template.key,
          destination: notebookTemplatePath(favourite.id),
        })
        break
      }
    }
  }

  return resolved
}

export async function fetchFavouriteItems(
  client: DataClient,
  limit = FAVOURITES_LIMIT,
): Promise<FavouriteItem[]> {
  const favourites = await fetchFavourites(client)

  const windowed = orderFavourites(
    favourites,
    Math.max(limit, FAVOURITES_RESOLVE_WINDOW),
  )

  const resolved = await resolveFavouriteItems(client, windowed)

  return resolved.slice(0, limit)
}

export function useFavouritesList(client: DataClient = notebookDataClient) {
  return useQuery({
    queryKey: favouritesQueryKeys.list(),
    queryFn: () => fetchFavourites(client),
    staleTime: 30_000,
  })
}

export interface SetFavouriteVariables {
  kind: FavouriteObjectKind
  objectId: string
  favourite: boolean
}

export function useSetFavourite(client: DataClient = notebookDataClient) {
  const queryClient = useQueryClient()

  const router = useRouter({ warn: false })

  return useMutation({
    mutationFn: async ({
      kind,
      objectId,
      favourite,
    }: SetFavouriteVariables) => {
      await setFavourite(client, kind, objectId, favourite)
    },
    onMutate: async ({ kind, objectId, favourite }) => {
      const previous =
        queryClient.getQueryData<Favourite[]>(favouritesQueryKeys.list()) ?? []

      const previousItems = queryClient.getQueryData<FavouriteItem[]>(
        favouritesQueryKeys.items(),
      )

      queryClient.setQueryData<Favourite[]>(
        favouritesQueryKeys.list(),
        orderFavourites(
          applyFavouriteChange(previous, kind, objectId, favourite),
        ),
      )

      if (!favourite) {
        queryClient.setQueryData<FavouriteItem[]>(
          favouritesQueryKeys.items(),
          (items) =>
            items?.filter(
              (item) => !(item.kind === kind && item.id === objectId),
            ),
        )
      }

      return { previous, previousItems }
    },
    onError: (_error, _variables, context) => {
      if (context?.previous) {
        queryClient.setQueryData(favouritesQueryKeys.list(), context.previous)
      }

      if (context?.previousItems !== undefined) {
        queryClient.setQueryData(
          favouritesQueryKeys.items(),
          context.previousItems,
        )
      }
    },
    onSettled: () => {
      // oxlint-disable-next-line typescript/no-unnecessary-condition -- The installed useRouter returns null outside a provider despite its non-null declaration; warn:false intentionally permits that runtime case.
      void router?.invalidate()

      requestShellRefresh()
      void queryClient.invalidateQueries({
        queryKey: favouritesQueryKeys.list(),
      })
      void queryClient.invalidateQueries({
        queryKey: favouritesQueryKeys.items(),
      })
    },
  })
}

export function useFavouriteState(
  kind: FavouriteObjectKind,
  objectId: string | null | undefined,
  client: DataClient = notebookDataClient,
) {
  const listQuery = useFavouritesList(client)
  const mutation = useSetFavourite(client)

  const isFavourite = useMemo(() => {
    if (!objectId) return false

    return (listQuery.data ?? []).some(
      (f) => f.kind === kind && f.id === objectId,
    )
  }, [listQuery.data, kind, objectId])

  return {
    isFavourite,
    setFavourite: (favourite: boolean) => {
      if (!objectId) return
      mutation.mutate({ kind, objectId, favourite })
    },
    pending: mutation.isPending,
    error: mutation.error,
  }
}
