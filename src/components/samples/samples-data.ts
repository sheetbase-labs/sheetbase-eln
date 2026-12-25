import { keepPreviousData, useQuery } from '@tanstack/react-query'

import type { SortingState } from '@tanstack/react-table'

import type { Tone } from '#/components/ui/status'
import type { DataClient } from '#/lib/data-client'
import { notebookDataClient } from '#/lib/notebook-data'
import { toSampleRecord } from '#/lib/samples'
import type { SampleRecord } from '#/lib/samples'
import type { RecordWire } from '#/lib/notebook-data'
import { containsPattern } from '#/lib/postgrest-contains'
import type { PostgrestColumns } from '#/lib/list-filter'
import { fetchMyProjectAssignments } from '#/lib/workspace-access'
import { statusWord } from '#/lib/status-words'
import { toneOf } from '#/lib/status-tone'

export interface SampleListRow {
  uuid: string
  id: string
  name: string
  type: string
  project: string
  quantity: string
  location: string
  status: { tone: Tone; label: string }
  tabs: string[]
  ownerId: string
  updatedAt: string
}

const STATUS = Object.fromEntries<SampleListRow['status']>(
  Object.entries({
    available: { tone: toneOf('available'), label: 'Available' },
    reserved: { tone: toneOf('reserved'), label: 'Reserved' },
    frozen: { tone: toneOf('frozen'), label: 'Frozen' },
    quarantined: { tone: toneOf('quarantined'), label: 'Quarantine' },
    expired: { tone: toneOf('expired'), label: 'Expired' },
    hold_exceeded: { tone: toneOf('hold_exceeded'), label: 'Hold exceeded' },
    consumed: { tone: toneOf('consumed'), label: 'Consumed' },
    disposed: { tone: toneOf('disposed'), label: 'Disposed' },
  }),
)

Object.setPrototypeOf(STATUS, null)

export function sampleStatus(
  status: string,
  releasedAt?: string | null,
  storageLocation?: string | null,
): SampleListRow['status'] {
  if (status === 'available') {
    if (releasedAt) return { tone: 'ok', label: 'Released' }

    return storageLocation === null || storageLocation === ''
      ? { tone: 'warn', label: 'Not placed' }
      : { tone: 'none', label: 'Stored' }
  }

  if (status === 'reserved') {
    return { tone: 'review', label: 'Awaiting measurement' }
  }

  return (
    STATUS[status] ?? {
      tone: 'none',
      label: statusWord(status),
    }
  )
}

export function toSampleListRow(
  record: SampleRecord,
  projectNames: Map<string, string>,
  meId: string | undefined,
): SampleListRow {
  const quantity =
    record.quantity != null
      ? `${record.quantity.toLocaleString('en-GB', { maximumFractionDigits: 2 })}${record.quantityUnit ? ` ${record.quantityUnit}` : ''}`
      : '—'

  const tabs: string[] = []

  if (record.archivedAt) {
    tabs.push('archived')
  } else if (record.status === 'consumed' || record.status === 'disposed') {
    tabs.push('consumed')
  } else {
    // Quarantine has its own tab; In stock is what is usable.
    if (record.status === 'quarantined') tabs.push('quarantine')
    else tabs.push('instock')

    if (record.status === 'reserved') tabs.push('awaiting')
  }

  if (!record.archivedAt && meId && record.createdByUserId === meId)
    tabs.push('mine')

  return {
    uuid: record.id,
    id: record.identifier,
    name: record.title,
    type: record.sampleType ?? '—',
    project: record.projectId
      ? (projectNames.get(record.projectId) ?? '—')
      : '—',
    quantity,
    location: record.storageLocation ?? '—',
    status: sampleStatus(
      record.status,
      record.releasedAt,
      record.storageLocation,
    ),
    tabs,
    ownerId: record.createdByUserId,
    updatedAt: record.updatedAt,
  }
}

export const sampleListQueryKeys = {
  page: ['ui-port', 'samples', 'page'] as const,
  projects: ['ui-port', 'samples', 'projects'] as const,
  writableProjects: ['ui-port', 'samples', 'projects', 'writable'] as const,
}

export const SAMPLE_TABS = [
  'instock',
  'mine',
  'awaiting',
  'quarantine',
  'consumed',
  'archived',
] as const

export type SampleTabKey = (typeof SAMPLE_TABS)[number]

export const SAMPLE_LIST_PAGE_SIZE = 200

const SAMPLE_BASE = 'kind=eq.sample&deleted_at=is.null'

const SAMPLE_SELECT =
  'select=id,workspace_id,project_id,kind,identifier,title,status,tags,structure_version,metadata_version,created_at,updated_at,archived_at,deleted_at,created_by_user_id,updated_by_user_id,properties,custom_fields'

export function sampleListFilters(
  tab: SampleTabKey,
  userId: string | undefined,
  query: string | undefined,
  filter?: string,
): string[] {
  const clauses = [
    SAMPLE_BASE,
    tab === 'archived' ? 'archived_at=not.is.null' : 'archived_at=is.null',
  ]

  if (tab === 'instock')
    clauses.push('status=not.in.(consumed,disposed,quarantined)')
  else if (tab === 'quarantine') clauses.push('status=eq.quarantined')
  else if (tab === 'awaiting') clauses.push('status=eq.reserved')
  else if (tab === 'consumed') clauses.push('status=in.(consumed,disposed)')
  else if (tab === 'mine')
    clauses.push(`created_by_user_id=eq.${encodeURIComponent(userId ?? '')}`)
  const term = (query ?? '').trim()

  if (term) {
    const pattern = encodeURIComponent(containsPattern(term))
    clauses.push(
      `or=(identifier.ilike.${pattern},title.ilike.${pattern},properties->>sampleType.ilike.${pattern},properties->>storageLocation.ilike.${pattern})`,
    )
  }

  if (filter) clauses.push(filter)

  return clauses
}

// The tab rules of sampleListFilters, run on a row in the browser, so a save
// that moves a sample out of the open tab (archived, disposed, ...) takes it
// off the list at once instead of after the next fetch.
export function sampleInTab(
  tab: SampleTabKey,
  userId: string | undefined,
): (row: SampleRecord) => boolean {
  return (row) => {
    if ((tab === 'archived') !== (row.archivedAt != null)) return false

    const gone = row.status === 'consumed' || row.status === 'disposed'

    switch (tab) {
      case 'instock':
        return !gone && row.status !== 'quarantined'
      case 'quarantine':
        return row.status === 'quarantined'
      case 'awaiting':
        return row.status === 'reserved'
      case 'consumed':
        return gone
      case 'mine':
        return row.createdByUserId === userId
      default:
        return true
    }
  }
}

export const SAMPLE_FILTER_COLUMNS: PostgrestColumns = {
  identifier: 'identifier',
  name: 'title',
  type: 'properties->>sampleType',
  location: 'properties->>storageLocation',
  // An available sample reads Released, Stored or Not placed in the list (see
  // sampleStatus), so the filter tells them apart the same way.
  status: {
    column: 'status',
    kind: 'exact',
    derived: {
      released: 'status.eq.available,properties->>releasedAt.not.is.null',
      stored:
        'status.eq.available,properties->>releasedAt.is.null,properties->>storageLocation.not.is.null,properties->>storageLocation.neq.""',
      not_placed:
        'status.eq.available,properties->>releasedAt.is.null,or(properties->>storageLocation.is.null,properties->>storageLocation.eq."")',
    },
  },
  project: { column: 'project_id', kind: 'exact' },
  owner: { column: 'created_by_user_id', kind: 'exact' },
  created: { column: 'created_at', kind: 'date' },
  updated: { column: 'updated_at', kind: 'date' },
}

const SAMPLE_SORT_COLUMNS = Object.fromEntries<string>(
  Object.entries({
    identifier: 'identifier_sort',
    name: 'title',
    type: 'properties->>sampleType',
    location: 'properties->>storageLocation',
    status: 'status',
    updated: 'updated_at',
  }),
)

Object.setPrototypeOf(SAMPLE_SORT_COLUMNS, null)

export function sampleOrder(sorting: SortingState | undefined): string {
  const first = sorting?.find((entry) => SAMPLE_SORT_COLUMNS[entry.id])

  if (!first) return 'created_at.desc,identifier_sort.desc'
  const direction = first.desc ? 'desc' : 'asc'

  return `${SAMPLE_SORT_COLUMNS[first.id]}.${direction}.nullslast,identifier_sort.${direction}`
}

export function useSampleList(
  tab: SampleTabKey,
  userId: string | undefined,
  query: string | undefined,
  limit: number = SAMPLE_LIST_PAGE_SIZE,
  client: DataClient = notebookDataClient,
  sorting?: SortingState,
  filter?: string,
) {
  const order = sampleOrder(sorting)

  return useQuery({
    queryKey: [
      ...sampleListQueryKeys.page,
      'rows',
      tab,
      userId,
      query,
      limit,
      order,
      filter,
    ],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<SampleRecord[]> =>
      (
        await client.list<RecordWire>(
          'records',
          `?${sampleListFilters(tab, userId, query, filter).join('&')}&order=${order}&limit=${limit}&${SAMPLE_SELECT}`,
        )
      ).map(toSampleRecord),
    staleTime: 15_000,
  })
}

export function useSampleTabCounts(
  userId: string | undefined,
  query: string | undefined,
  client: DataClient = notebookDataClient,
  filter?: string,
) {
  return useQuery({
    queryKey: [...sampleListQueryKeys.page, 'counts', userId, query, filter],
    placeholderData: keepPreviousData,
    queryFn: async (): Promise<Record<SampleTabKey, number>> => {
      const totals: Record<SampleTabKey, number> = {
        instock: 0,
        mine: 0,
        awaiting: 0,
        quarantine: 0,
        consumed: 0,
        archived: 0,
      }

      await Promise.all(
        SAMPLE_TABS.map(async (tab) => {
          totals[tab] = await client.count(
            'records',
            `?${sampleListFilters(tab, userId, query, filter).join('&')}`,
          )
        }),
      )

      return totals
    },
    staleTime: 15_000,
  })
}

export function useProjectNames(client: DataClient = notebookDataClient) {
  return useQuery({
    queryKey: sampleListQueryKeys.projects,
    queryFn: async () => {
      const rows = await client.list<{ id: string; title: string }>(
        'projects',
        '?select=id,title',
      )

      return new Map(rows.map((r) => [r.id, r.title]))
    },
    staleTime: 60_000,
  })
}

export function useWritableProjectNames(
  client: DataClient = notebookDataClient,
) {
  return useQuery({
    queryKey: sampleListQueryKeys.writableProjects,
    queryFn: async () => {
      const [rows, assignments] = await Promise.all([
        client.list<{ id: string; title: string; archived_at: string | null }>(
          'projects',
          '?select=id,title,archived_at&order=title.asc',
        ),
        fetchMyProjectAssignments(client),
      ])

      const writable = new Set(
        assignments.filter((a) => a.can_edit).map((a) => a.project_id),
      )

      return new Map(
        rows
          .filter((r) => writable.has(r.id) && !r.archived_at)
          .map((r) => [r.id, r.title] as const),
      )
    },
    staleTime: 60_000,
  })
}

export function distinctLocations(
  values: readonly (string | null | undefined)[],
): string[] {
  const seen = new Map<string, string>()

  for (const value of values) {
    const trimmed = value?.trim()

    if (trimmed && !seen.has(trimmed.toLowerCase()))
      seen.set(trimmed.toLowerCase(), trimmed)
  }

  return [...seen.values()].sort((a, b) =>
    a.localeCompare(b, 'en-GB', { numeric: true, sensitivity: 'base' }),
  )
}

export const storageLocationsQueryKey = [
  'ui-port',
  'samples',
  'locations',
] as const

export async function fetchStorageLocations(
  client: DataClient,
): Promise<string[]> {
  const rows = await client.list<{ location: string | null }>(
    'rpc/sample_storage_locations',
    '?select=location',
  )

  return distinctLocations(rows.map((row) => row.location))
}

export function useStorageLocations(
  client: DataClient = notebookDataClient,
  enabled = true,
) {
  return useQuery({
    queryKey: storageLocationsQueryKey,
    queryFn: () => fetchStorageLocations(client),
    staleTime: 60_000,
    enabled,
  })
}
