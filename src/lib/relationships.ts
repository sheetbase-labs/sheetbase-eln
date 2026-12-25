import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'

import type { DataClient } from './data-client'
import { relationshipLabel } from './lineage-data'
import { recordDestination } from './navigation'
import {
  fetchLinksForRecord,
  fetchRecord,
  notebookDataClient,
  toLink,
} from './notebook-data'
import type { NotebookLink, RecordLinkWire } from './notebook-data'
import { listByIds } from '#/lib/chunk-ids'
import { fetchDatasetLinkTargets } from './dataset-link-targets'

export const RELATIONSHIP_SOURCE_LIMIT = 50

export const relationshipQueryKeys = {
  links: (recordId: string) => ['relationships', 'links', recordId] as const,
  endpoints: (idsKey: string) =>
    ['relationships', 'endpoints', idsKey] as const,
}

export type RelationshipDirection = 'outgoing' | 'incoming'

export type RelationshipRowState =
  'available' | 'archived' | 'deleted' | 'missing' | 'permission-restricted'

export interface RelationshipEndpoint {
  id: string
  kind: string
  identifier: string
  title: string
  archivedAt: string | null
  deletedAt: string | null
}

export interface RelationshipRow {
  linkId: string
  direction: RelationshipDirection
  linkType: string

  label: string
  otherRecordId: string | null

  /** The kind of record at the other end, where it could be read. */
  recordKind?: string | null
  state: RelationshipRowState

  title: string

  identifier: string | null

  destination: string | null

  createdAt: string

  createdByUserId: string | null

  duplicateCount: number
}

async function quiet<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise
  } catch {
    return fallback
  }
}

export function fetchIncomingLinksForRecord(
  client: DataClient,
  recordId: string,
  limit = RELATIONSHIP_SOURCE_LIMIT,
): Promise<NotebookLink[]> {
  return client
    .list<RecordLinkWire>(
      'record_links',
      `?target_record_id=eq.${encodeURIComponent(recordId)}&order=created_at.asc&limit=${limit}`,
    )
    .then((rows) => rows.map(toLink))
}

export function fetchIncomingLinksByIdentifier(
  client: DataClient,
  identifier: string,
  limit = RELATIONSHIP_SOURCE_LIMIT,
): Promise<NotebookLink[]> {
  return client
    .list<RecordLinkWire>(
      'record_links',
      `?target_identifier=eq.${encodeURIComponent(identifier)}&order=created_at.asc&limit=${limit}`,
    )
    .then((rows) =>
      rows.filter((row) => row.target_record_id === null).map(toLink),
    )
}

export interface RelationshipLinks {
  outgoing: NotebookLink[]
  incoming: NotebookLink[]
}

export async function fetchRelationshipLinks(
  client: DataClient,
  recordId: string,
): Promise<RelationshipLinks> {
  const [outgoing, incomingById, seed] = await Promise.all([
    quiet(fetchLinksForRecord(client, recordId), []),
    quiet(fetchIncomingLinksForRecord(client, recordId), []),
    quiet(fetchRecord(client, recordId), null),
  ])

  const seen = new Set(outgoing.map((link) => link.id))
  const incoming: NotebookLink[] = []

  const takeIncoming = (link: NotebookLink) => {
    if (link.sourceRecordId === recordId) return

    if (seen.has(link.id)) return
    seen.add(link.id)
    incoming.push(link)
  }

  for (const link of incomingById) takeIncoming(link)

  const dataset = seed
    ? null
    : await quiet(
        fetchDatasetLinkTargets(client, [recordId]).then((targets) =>
          targets.get(recordId),
        ),
        undefined,
      )

  const identifiers = dataset
    ? [dataset.id, ...(dataset.display_id ? [dataset.display_id] : [])]
    : seed?.identifier
      ? [seed.identifier]
      : []

  const byIdentifiers = await Promise.all(
    [...new Set(identifiers)].map((identifier) =>
      quiet(fetchIncomingLinksByIdentifier(client, identifier), []),
    ),
  )

  for (const links of byIdentifiers) {
    for (const link of links) {
      if (!dataset || link.targetKind === 'dataset') takeIncoming(link)
    }
  }

  return { outgoing, incoming }
}

interface RelationshipEndpointWire {
  id: string
  kind: string
  identifier: string
  title: string
  archived_at: string | null
  deleted_at: string | null
}

export async function fetchRelationshipEndpoints(
  client: DataClient,
  ids: readonly string[],
  datasetReferences: readonly string[] = [],
): Promise<Map<string, RelationshipEndpoint>> {
  const unique = [...new Set(ids)].filter(Boolean)

  const rows = await quiet(
    listByIds(unique, (inList) =>
      client.list<RelationshipEndpointWire>(
        'records',
        `?id=in.(${inList})&select=id,kind,identifier,title,archived_at,deleted_at`,
      ),
    ),
    [],
  )

  const byId = new Map<string, RelationshipEndpoint>()

  for (const row of rows) {
    byId.set(row.id, {
      id: row.id,
      kind: row.kind,
      identifier: row.identifier,
      title: row.title,
      archivedAt: row.archived_at,
      deletedAt: row.deleted_at,
    })
  }

  const datasets = await fetchDatasetLinkTargets(client, datasetReferences)

  for (const [reference, dataset] of datasets) {
    byId.set(`dataset:${reference}`, {
      id: dataset.id,
      kind: 'dataset',
      identifier: dataset.display_id ?? dataset.id,
      title: dataset.name,
      archivedAt: dataset.archived_at,
      deletedAt: null,
    })
  }

  return byId
}

export function lifecycleToRowState(
  endpoint: Pick<RelationshipEndpoint, 'archivedAt' | 'deletedAt'> | null,
  hasCounterparty: boolean,
): RelationshipRowState {
  if (!hasCounterparty) return 'missing'

  if (!endpoint) return 'permission-restricted'

  if (endpoint.deletedAt !== null) return 'deleted'

  if (endpoint.archivedAt !== null) return 'archived'

  return 'available'
}

function toRelationshipRow(
  link: NotebookLink,
  direction: RelationshipDirection,
  recordId: string,
  endpoints: Map<string, RelationshipEndpoint>,
  typeLabels?: Record<string, string>,
): RelationshipRow | null {
  const otherRecordId =
    direction === 'outgoing' ? link.targetRecordId : link.sourceRecordId

  if (otherRecordId !== null && otherRecordId === recordId) return null

  const datasetTarget =
    direction === 'outgoing' && link.targetKind === 'dataset'

  const endpoint = datasetTarget
    ? (endpoints.get(
        `dataset:${link.targetRecordId ?? link.targetIdentifier}`,
      ) ?? null)
    : otherRecordId
      ? (endpoints.get(otherRecordId) ?? null)
      : null

  const state = lifecycleToRowState(
    endpoint,
    datasetTarget || otherRecordId !== null,
  )

  const label = typeLabels?.[link.linkType] ?? relationshipLabel(link.linkType)
  const available = state === 'available' && endpoint !== null

  return {
    linkId: link.id,
    direction,
    linkType: link.linkType,
    label,
    otherRecordId,
    recordKind: endpoint?.kind ?? null,
    state,
    title:
      state === 'permission-restricted'
        ? 'Restricted record'
        : (endpoint?.title ?? link.targetIdentifier),
    identifier:
      state === 'permission-restricted'
        ? null
        : (endpoint?.identifier ?? link.targetIdentifier),
    destination: available
      ? recordDestination(endpoint.kind, endpoint.id)
      : null,
    createdAt: link.createdAt,
    createdByUserId: link.createdByUserId,
    duplicateCount: 1,
  }
}

export interface AggregatedRelationships {
  outgoing: RelationshipRow[]
  incoming: RelationshipRow[]
}

export function buildRelationshipRows(
  recordId: string,
  links: RelationshipLinks,
  endpoints: Map<string, RelationshipEndpoint>,
  typeLabels?: Record<string, string>,
): AggregatedRelationships {
  return {
    outgoing: collectRows(
      'outgoing',
      recordId,
      links.outgoing,
      endpoints,
      typeLabels,
    ),
    incoming: collectRows(
      'incoming',
      recordId,
      links.incoming,
      endpoints,
      typeLabels,
    ),
  }
}

function collapseKey(
  direction: RelationshipDirection,
  link: NotebookLink,
): string {
  const counterparty =
    direction === 'outgoing'
      ? (link.targetRecordId ?? `identifier:${link.targetIdentifier}`)
      : link.sourceRecordId

  return `${link.linkType}|${counterparty}`
}

function collectRows(
  direction: RelationshipDirection,
  recordId: string,
  links: NotebookLink[],
  endpoints: Map<string, RelationshipEndpoint>,
  typeLabels?: Record<string, string>,
): RelationshipRow[] {
  const rows: RelationshipRow[] = []
  const seen = new Map<string, RelationshipRow>()

  for (const link of links) {
    const row = toRelationshipRow(
      link,
      direction,
      recordId,
      endpoints,
      typeLabels,
    )

    if (!row) continue
    const key = collapseKey(direction, link)
    const existing = seen.get(key)

    if (existing) {
      existing.duplicateCount += 1
    } else {
      seen.set(key, row)
      rows.push(row)
    }
  }

  return rows
}

export function relationshipCounterpartyIds(
  recordId: string,
  links: RelationshipLinks,
): string[] {
  const ids = new Set<string>()

  for (const link of links.outgoing) {
    if (link.targetRecordId && link.targetRecordId !== recordId) {
      ids.add(link.targetRecordId)
    }
  }

  for (const link of links.incoming) {
    if (link.sourceRecordId !== recordId) ids.add(link.sourceRecordId)
  }

  return [...ids]
}

export interface RelationshipsResult {
  outgoing: RelationshipRow[]
  incoming: RelationshipRow[]
  isLoading: boolean
}

export function useRelationships(
  recordId: string | null,
  enabled = true,
  typeLabels?: Record<string, string>,
): RelationshipsResult {
  const linksQuery = useQuery({
    queryKey: relationshipQueryKeys.links(recordId ?? 'none'),
    queryFn: () => fetchRelationshipLinks(notebookDataClient, recordId!),
    enabled: enabled && Boolean(recordId),
    staleTime: 10_000,
  })

  const counterpartyIds = useMemo(
    () =>
      linksQuery.data
        ? relationshipCounterpartyIds(recordId ?? '', linksQuery.data)
        : [],
    [linksQuery.data, recordId],
  )

  const datasetReferences = useMemo(
    () =>
      linksQuery.data?.outgoing
        .filter((link) => link.targetKind === 'dataset')
        .map((link) => link.targetRecordId ?? link.targetIdentifier) ?? [],
    [linksQuery.data],
  )

  const endpointsQuery = useQuery({
    queryKey: relationshipQueryKeys.endpoints(
      JSON.stringify([counterpartyIds, datasetReferences]),
    ),
    queryFn: () =>
      fetchRelationshipEndpoints(
        notebookDataClient,
        counterpartyIds,
        datasetReferences,
      ),
    enabled:
      enabled &&
      Boolean(recordId) &&
      (counterpartyIds.length > 0 || datasetReferences.length > 0),
    staleTime: 10_000,
  })

  const rows = useMemo(
    () =>
      buildRelationshipRows(
        recordId ?? '',
        linksQuery.data ?? { outgoing: [], incoming: [] },
        endpointsQuery.data ?? new Map(),
        typeLabels,
      ),
    [recordId, linksQuery.data, endpointsQuery.data, typeLabels],
  )

  return {
    outgoing: rows.outgoing,
    incoming: rows.incoming,
    isLoading: linksQuery.isLoading || endpointsQuery.isLoading,
  }
}
