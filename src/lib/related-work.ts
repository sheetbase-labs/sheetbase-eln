import { useQuery } from '@tanstack/react-query'

import type { DataClient } from './data-client'
import { fetchDatasetRelationshipsFor } from './dataset-explorer-data'
import { fetchLineageLinks, relationshipLabel } from './lineage-data'
import {
  datasetPath,
  notebookTemplatePath,
  projectPath,
  recordDestination,
  sheetPath,
} from './navigation'
import {
  fetchLinksForRecord,
  fetchProject,
  fetchRecord,
  fetchRecordsForProject,
  notebookDataClient,
  recordKindLabel,
} from './notebook-data'
import { fetchSheetInstance } from './sheet-instance-data'
import { fetchTemplateUsage } from './templates'
import { listByIds } from '#/lib/chunk-ids'

export type RelatedWorkKind =
  'record' | 'dataset' | 'sheet' | 'template' | 'project'

export interface RelatedWorkItem {
  kind: RelatedWorkKind
  id: string

  recordKind: string | null
  label: string
  identifier: string | null

  reason: string

  destination: string
}

export const RELATED_WORK_LIMIT = 12

export const RELATED_WORK_SOURCE_LIMIT = 25

export const relatedWorkQueryKeys = {
  related: (kind: string, id: string) => ['related-work', kind, id] as const,
}

export function searchResultToRelatedKind(
  resultType: string,
): RelatedWorkKind | null {
  switch (resultType) {
    case 'comment':
      return null
    case 'dataset':
      return 'dataset'
    case 'sheet':
      return 'sheet'
    case 'template':
      return 'template'
    case 'project':
      return 'project'
    default:
      return 'record'
  }
}

export function outgoingLinkReason(
  linkType: string,
  identifier: string,
): string {
  switch (linkType) {
    case 'template':
      return `Created from template ${identifier}`
    case 'dataset':
    case 'analysis':
      return `Derived from dataset ${identifier}`
    case 'sample':
      return `Uses sample ${identifier}`
    case 'material':
      return `Uses material ${identifier}`
    case 'protocol':
      return `Uses protocol ${identifier}`
    case 'file':
      return `Has file ${identifier}`
    case 'booking':
      return `Booked ${identifier}`
    case 'general':
      return `Linked to ${identifier}`
    default: {
      const label = relationshipLabel(linkType)

      if (!label || label === linkType) return `Linked to ${identifier}`

      return `${label.charAt(0).toUpperCase()}${label.slice(1)} ${identifier}`
    }
  }
}

export function incomingLinkReason(
  linkType: string,
  identifier: string,
): string {
  switch (linkType) {
    case 'template':
      return `Used as template in ${identifier}`
    case 'sample':
      return `Used as sample in ${identifier}`
    case 'material':
      return `Used as material in ${identifier}`
    case 'protocol':
      return `Used as protocol in ${identifier}`
    case 'dataset':
    case 'analysis':
      return `Used as dataset in ${identifier}`
    default:
      return `Linked by ${identifier}`
  }
}

export interface RelatedWorkCandidate {
  kind: RelatedWorkKind
  id: string
  recordKind?: string | null
  label: string
  identifier?: string | null
  reason: string
  rank: number
}

export function relatedDestination(
  kind: RelatedWorkKind,
  id: string,
  recordKind: string | null = null,
): string {
  switch (kind) {
    case 'dataset':
      return datasetPath(id)
    case 'sheet':
      return sheetPath(id)
    case 'template':
      return notebookTemplatePath(id)
    case 'project':
      return projectPath(id)
    default:
      return recordDestination(recordKind ?? '', id)
  }
}

export function relatedKindLabel(
  kind: RelatedWorkKind,
  recordKind: string | null = null,
): string {
  if (kind === 'record') return recordKindLabel(recordKind ?? 'record')

  switch (kind) {
    case 'dataset':
      return 'Dataset'
    case 'sheet':
      return 'Sheet'
    case 'template':
      return 'Template'
    case 'project':
      return 'Project'
  }
}

export function assembleRelatedWork(
  seedKind: RelatedWorkKind,
  seedId: string,
  candidates: RelatedWorkCandidate[],
): RelatedWorkItem[] {
  const strongest = new Map<string, RelatedWorkCandidate>()

  for (const candidate of candidates) {
    if (!candidate.id || !candidate.label) continue

    if (candidate.kind === seedKind && candidate.id === seedId) continue
    const key = `${candidate.kind}:${candidate.id}`
    const prev = strongest.get(key)

    if (!prev || candidate.rank < prev.rank) strongest.set(key, candidate)
  }

  return [...strongest.values()]
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) ||
        a.label.localeCompare(b.label) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .slice(0, RELATED_WORK_LIMIT)
    .map((candidate) => ({
      kind: candidate.kind,
      id: candidate.id,
      recordKind: candidate.recordKind ?? null,
      label: candidate.label,
      identifier: candidate.identifier ?? null,
      reason: candidate.reason,
      destination: relatedDestination(
        candidate.kind,
        candidate.id,
        candidate.recordKind ?? null,
      ),
    }))
}

interface IncomingLinkWire {
  id: string
  source_record_id: string
  target_kind: string
  target_identifier: string
  link_type: string
  created_at: string
}

interface RecordLabelWire {
  id: string
  kind: string
  identifier: string
  title: string
  archived_at: string | null
  deleted_at: string | null
}

interface SheetProvenanceWire {
  id: string
  name: string
  lifecycle: string
  notebook_record_id: string | null
  duplicated_from_instance_id: string | null
  source_definition_version_id: string | null
}

interface DatasetIdentityWire {
  id: string
  name: string
  lifecycle: string
  schema_version_id: string
}

interface TemplateLabelWire {
  id: string
  key: string
  name: string
  lifecycle: string
}

async function quiet<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise
  } catch {
    return fallback
  }
}

async function resolveRecordLabels(
  client: DataClient,
  ids: readonly string[],
): Promise<Map<string, { kind: string; identifier: string; title: string }>> {
  const unique = [...new Set(ids)].filter(Boolean)

  if (unique.length === 0) return new Map()

  const rows = await quiet(
    listByIds(unique, (inList) =>
      client.list<RecordLabelWire>(
        'records',
        `?id=in.(${inList})&select=id,kind,identifier,title,archived_at,deleted_at`,
      ),
    ),
    [],
  )

  const byId = new Map<
    string,
    { kind: string; identifier: string; title: string }
  >()

  for (const row of rows) {
    if (row.archived_at !== null || row.deleted_at !== null) continue
    byId.set(row.id, {
      kind: row.kind,
      identifier: row.identifier,
      title: row.title,
    })
  }

  return byId
}

async function resolveDatasetByName(
  client: DataClient,
  name: string,
): Promise<{ id: string; name: string } | null> {
  if (!name) return null

  const rows = await quiet(
    client.list<DatasetIdentityWire>(
      'datasets',
      `?name=eq.${encodeURIComponent(name)}&select=id,name,lifecycle&limit=1`,
    ),
    [],
  )

  const row = rows.at(0)

  if (!row || row.lifecycle !== 'active') return null

  return { id: row.id, name: row.name }
}

export async function fetchRelatedWork(
  kind: RelatedWorkKind,
  id: string,
  client: DataClient = notebookDataClient,
): Promise<RelatedWorkItem[]> {
  if (!id) return []

  try {
    const items = await fetchRelatedFor(kind, id, client)

    return items.filter((item) => !(item.kind === kind && item.id === id))
  } catch {
    return []
  }
}

function fetchRelatedFor(
  kind: RelatedWorkKind,
  id: string,
  client: DataClient,
): Promise<RelatedWorkItem[]> {
  switch (kind) {
    case 'record':
      return fetchRelatedForRecord(client, id)
    case 'dataset':
      return fetchRelatedForDataset(client, id)
    case 'sheet':
      return fetchRelatedForSheet(client, id)
    case 'template':
      return fetchRelatedForTemplate(client, id)
    case 'project':
      return fetchRelatedForProject(client, id)
  }
}

async function fetchRelatedForRecord(
  client: DataClient,
  recordId: string,
): Promise<RelatedWorkItem[]> {
  const seed = await quiet(fetchRecord(client, recordId), null)

  if (!seed || seed.archivedAt !== null || seed.deletedAt !== null) return []

  const encodedId = encodeURIComponent(recordId)

  const linkSelect =
    'select=id,source_record_id,target_kind,target_identifier,link_type,created_at'

  const [outgoing, incoming, lineageLinks, incomingByIdentifier, sheets] =
    await Promise.all([
      quiet(fetchLinksForRecord(client, recordId), []),
      quiet(
        client.list<IncomingLinkWire>(
          'record_links',
          `?target_record_id=eq.${encodedId}&order=created_at.desc&limit=${RELATED_WORK_SOURCE_LIMIT}&${linkSelect}`,
        ),
        [],
      ),

      quiet(fetchLineageLinks(client, [recordId]), []),

      seed.identifier
        ? quiet(
            client.list<IncomingLinkWire>(
              'record_links',
              `?target_identifier=eq.${encodeURIComponent(seed.identifier)}&order=created_at.desc&limit=${RELATED_WORK_SOURCE_LIMIT}&${linkSelect}`,
            ),
            [],
          )
        : Promise.resolve<IncomingLinkWire[]>([]),
      quiet(
        client.list<SheetProvenanceWire>(
          'sheet_instances',
          `?notebook_record_id=eq.${encodedId}&select=id,name,lifecycle,notebook_record_id,duplicated_from_instance_id,source_definition_version_id`,
        ),
        [],
      ),
    ])

  const outRecords: { id: string; recordKind: string; reason: string }[] = []
  const outDatasets: { name: string; reason: string }[] = []

  const pushOutgoing = (
    targetRecordId: string | null,
    targetKind: string,
    targetIdentifier: string,
    linkType: string,
  ) => {
    const reason = outgoingLinkReason(linkType, targetIdentifier)

    if (targetRecordId && targetRecordId !== recordId) {
      outRecords.push({ id: targetRecordId, recordKind: targetKind, reason })
    } else if (
      !targetRecordId &&
      targetKind === 'dataset' &&
      targetIdentifier
    ) {
      outDatasets.push({ name: targetIdentifier, reason })
    }
  }

  for (const link of outgoing) {
    pushOutgoing(
      link.targetRecordId,
      link.targetKind,
      link.targetIdentifier,
      link.linkType,
    )
  }

  for (const link of lineageLinks) {
    if (link.source_record_id === recordId) {
      pushOutgoing(
        link.target_record_id,
        link.target_kind,
        link.target_identifier,
        link.link_type,
      )
    }
  }

  const incomingLinkType = new Map<string, string>()

  const noteIncoming = (sourceId: string, linkType: string) => {
    if (!sourceId || sourceId === recordId) return

    if (!incomingLinkType.has(sourceId))
      incomingLinkType.set(sourceId, linkType)
  }

  for (const link of incoming)
    noteIncoming(link.source_record_id, link.link_type)

  for (const link of lineageLinks) {
    if (link.target_record_id === recordId) {
      noteIncoming(link.source_record_id, link.link_type)
    }
  }

  for (const link of incomingByIdentifier) {
    noteIncoming(link.source_record_id, link.link_type)
  }

  const [recordLabels, datasetTargets] = await Promise.all([
    resolveRecordLabels(client, [
      ...outRecords.map((t) => t.id),
      ...incomingLinkType.keys(),
    ]),
    Promise.all(
      outDatasets.map(async (t) => ({
        resolved: await resolveDatasetByName(client, t.name),
        reason: t.reason,
      })),
    ),
  ])

  const candidates: RelatedWorkCandidate[] = []

  for (const target of outRecords) {
    const resolved = recordLabels.get(target.id)

    if (!resolved) continue
    candidates.push({
      kind: 'record',
      id: target.id,
      recordKind: resolved.kind,
      label: resolved.title,
      identifier: resolved.identifier,
      reason: target.reason,
      rank: 0,
    })
  }

  for (const [sourceId, linkType] of incomingLinkType) {
    const resolved = recordLabels.get(sourceId)

    if (!resolved) continue
    candidates.push({
      kind: 'record',
      id: sourceId,
      recordKind: resolved.kind,
      label: resolved.title,
      identifier: resolved.identifier,
      reason: incomingLinkReason(linkType, resolved.identifier),
      rank: 0,
    })
  }

  for (const { resolved, reason } of datasetTargets) {
    if (!resolved) continue
    candidates.push({
      kind: 'dataset',
      id: resolved.id,
      label: resolved.name,
      reason,
      rank: 1,
    })
  }

  for (const sheet of sheets) {
    if (sheet.lifecycle !== 'active') continue
    candidates.push({
      kind: 'sheet',
      id: sheet.id,
      label: sheet.name,
      reason: 'Sheet for this record',
      rank: 1,
    })
  }

  return assembleRelatedWork('record', recordId, candidates)
}

async function fetchRelatedForDataset(
  client: DataClient,
  datasetId: string,
): Promise<RelatedWorkItem[]> {
  const encodedId = encodeURIComponent(datasetId)

  const [seedRows, incoming] = await Promise.all([
    quiet(
      client.list<DatasetIdentityWire>(
        'datasets',
        `?id=eq.${encodedId}&select=id,name,lifecycle,schema_version_id&limit=1`,
      ),
      [],
    ),
    quiet(
      client.list<IncomingLinkWire>(
        'record_links',
        `?target_record_id=eq.${encodedId}&order=created_at.desc&limit=${RELATED_WORK_SOURCE_LIMIT}` +
          `&select=id,source_record_id,target_kind,target_identifier,link_type,created_at`,
      ),
      [],
    ),
  ])

  const seed = seedRows.at(0)

  if (!seed || seed.lifecycle !== 'active') return []

  const siblingCandidates: RelatedWorkCandidate[] = []

  if (seed.schema_version_id) {
    const versions = await quiet(
      client.list<{ id: string; schema_id: string }>(
        'dataset_schema_versions',
        `?id=eq.${encodeURIComponent(seed.schema_version_id)}&select=id,schema_id&limit=1`,
      ),
      [],
    )

    const schemaId = versions[0]?.schema_id ?? null

    if (schemaId) {
      const relationships = await quiet(
        fetchDatasetRelationshipsFor(client, schemaId),
        [],
      )

      const siblingSchemaIds = [
        ...new Set(
          relationships.flatMap((rel) => [
            rel.source_schema_id,
            rel.target_schema_id,
          ]),
        ),
      ].filter((id) => id !== schemaId)

      if (siblingSchemaIds.length > 0) {
        const siblingVersions = await quiet(
          listByIds(siblingSchemaIds, (inList) =>
            client.list<{ id: string; schema_id: string }>(
              'dataset_schema_versions',
              `?schema_id=in.(${inList})&select=id,schema_id`,
            ),
          ),
          [],
        )

        const versionIds = siblingVersions.map((v) => v.id)

        if (versionIds.length > 0) {
          const siblings = (
            await quiet(
              listByIds(versionIds, (inList) =>
                client.list<DatasetIdentityWire>(
                  'datasets',
                  `?schema_version_id=in.(${inList})&select=id,name,lifecycle&limit=${RELATED_WORK_SOURCE_LIMIT}`,
                ),
              ),
              [],
            )
          ).slice(0, RELATED_WORK_SOURCE_LIMIT)

          for (const sibling of siblings) {
            if (sibling.id === datasetId || sibling.lifecycle !== 'active')
              continue
            siblingCandidates.push({
              kind: 'dataset',
              id: sibling.id,
              label: sibling.name,
              reason: `Shares schema with ${seed.name}`,
              rank: 1,
            })
          }
        }
      }
    }
  }

  const sourceLabels = await resolveRecordLabels(
    client,
    incoming
      .map((link) => link.source_record_id)
      .filter((id) => id !== datasetId),
  )

  const candidates: RelatedWorkCandidate[] = [...siblingCandidates]

  for (const link of incoming) {
    if (link.source_record_id === datasetId) continue
    const resolved = sourceLabels.get(link.source_record_id)

    if (!resolved) continue
    candidates.push({
      kind: 'record',
      id: link.source_record_id,
      recordKind: resolved.kind,
      label: resolved.title,
      identifier: resolved.identifier,
      reason: incomingLinkReason(link.link_type, resolved.identifier),
      rank: 0,
    })
  }

  return assembleRelatedWork('dataset', datasetId, candidates)
}

async function fetchRelatedForSheet(
  client: DataClient,
  sheetId: string,
): Promise<RelatedWorkItem[]> {
  const seed = await quiet(fetchSheetInstance(sheetId, client), null)

  if (!seed || seed.lifecycle !== 'active') return []
  const candidates: RelatedWorkCandidate[] = []

  if (seed.notebookRecordId) {
    const record = await quiet(fetchRecord(client, seed.notebookRecordId), null)

    if (record && record.archivedAt === null && record.deletedAt === null) {
      candidates.push({
        kind: 'record',
        id: record.id,
        recordKind: record.kind,
        label: record.title,
        identifier: record.identifier,
        reason: `Sheet for record ${record.identifier}`,
        rank: 1,
      })
    }
  }

  if (seed.duplicatedFromInstanceId) {
    const origin = await quiet(
      fetchSheetInstance(seed.duplicatedFromInstanceId, client),
      null,
    )

    if (origin && origin.lifecycle === 'active') {
      candidates.push({
        kind: 'sheet',
        id: origin.id,
        label: origin.name,
        reason: `Duplicated from sheet ${origin.name}`,
        rank: 1,
      })
    }
  }

  if (seed.sourceDefinitionVersionId) {
    const siblings = await quiet(
      client.list<SheetProvenanceWire>(
        'sheet_instances',
        `?source_definition_version_id=eq.${encodeURIComponent(seed.sourceDefinitionVersionId)}` +
          `&limit=${RELATED_WORK_SOURCE_LIMIT}&select=id,name,lifecycle,notebook_record_id,duplicated_from_instance_id,source_definition_version_id`,
      ),
      [],
    )

    for (const sibling of siblings) {
      if (sibling.id === sheetId || sibling.lifecycle !== 'active') continue
      candidates.push({
        kind: 'sheet',
        id: sibling.id,
        label: sibling.name,
        reason: 'Same model',
        rank: 2,
      })
    }
  }

  return assembleRelatedWork('sheet', sheetId, candidates)
}

async function fetchRelatedForTemplate(
  client: DataClient,
  templateId: string,
): Promise<RelatedWorkItem[]> {
  const encodedId = encodeURIComponent(templateId)

  const [usage, outgoing, incoming, templateRows] = await Promise.all([
    quiet(fetchTemplateUsage(client, templateId), []),
    quiet(fetchLinksForRecord(client, templateId), []),
    quiet(
      client.list<IncomingLinkWire>(
        'record_links',
        `?target_record_id=eq.${encodedId}&order=created_at.desc&limit=${RELATED_WORK_SOURCE_LIMIT}` +
          `&select=id,source_record_id,target_kind,target_identifier,link_type,created_at`,
      ),
      [],
    ),
    quiet(
      client.list<TemplateLabelWire>(
        'notebook_templates',
        `?id=eq.${encodedId}&select=id,key,name,lifecycle&limit=1`,
      ),
      [],
    ),
  ])

  const template = templateRows.at(0)

  if (template && template.lifecycle !== 'active') return []

  const usageIds = new Set(
    usage.map((u) => u.recordId).filter((id) => id !== templateId),
  )

  const incomingIds = incoming
    .map((link) => link.source_record_id)
    .filter((id) => id !== templateId && !usageIds.has(id))

  const outgoingIds = outgoing
    .map((link) => link.targetRecordId)
    .filter((id): id is string => Boolean(id) && id !== templateId)

  const labels = await resolveRecordLabels(client, [
    ...usageIds,
    ...incomingIds,
    ...outgoingIds,
  ])

  const incomingLinkType = new Map(
    incoming.map((link) => [link.source_record_id, link.link_type] as const),
  )

  const candidates: RelatedWorkCandidate[] = []

  for (const recordId of usageIds) {
    const resolved = labels.get(recordId)

    if (!resolved) continue
    candidates.push({
      kind: 'record',
      id: recordId,
      recordKind: resolved.kind,
      label: resolved.title,
      identifier: resolved.identifier,
      reason: `Used as template in ${resolved.identifier}`,
      rank: 0,
    })
  }

  for (const sourceId of incomingIds) {
    const resolved = labels.get(sourceId)

    if (!resolved) continue
    candidates.push({
      kind: 'record',
      id: sourceId,
      recordKind: resolved.kind,
      label: resolved.title,
      identifier: resolved.identifier,
      reason: incomingLinkReason(
        incomingLinkType.get(sourceId) ?? 'general',
        resolved.identifier,
      ),
      rank: 0,
    })
  }

  for (const link of outgoing) {
    if (!link.targetRecordId || link.targetRecordId === templateId) continue
    const resolved = labels.get(link.targetRecordId)

    if (!resolved) continue
    candidates.push({
      kind: 'record',
      id: link.targetRecordId,
      recordKind: resolved.kind,
      label: resolved.title,
      identifier: resolved.identifier,
      reason: outgoingLinkReason(link.linkType, link.targetIdentifier),
      rank: 0,
    })
  }

  return assembleRelatedWork('template', templateId, candidates)
}

async function fetchRelatedForProject(
  client: DataClient,
  projectId: string,
): Promise<RelatedWorkItem[]> {
  const [project, records] = await Promise.all([
    quiet(fetchProject(client, projectId), null),
    quiet(fetchRecordsForProject(client, projectId), []),
  ])

  if (!project) return []
  const candidates: RelatedWorkCandidate[] = []

  for (const record of records.slice(0, RELATED_WORK_SOURCE_LIMIT)) {
    if (record.archivedAt !== null || record.deletedAt != null) continue
    candidates.push({
      kind: 'record',
      id: record.id,
      recordKind: record.kind,
      label: record.title,
      identifier: record.identifier,
      reason: 'In this project',
      rank: 1,
    })
  }

  return assembleRelatedWork('project', projectId, candidates)
}

export function useRelatedWork(
  kind: RelatedWorkKind,
  id: string | null,
  enabled = true,
) {
  // SAFETY: `enabled` below is false exactly while `id` is null, and React Query runs a query function only while its query is enabled.
  return useQuery({
    queryKey: relatedWorkQueryKeys.related(kind, id ?? 'none'),
    queryFn: () => fetchRelatedWork(kind, id as string),
    enabled: enabled && Boolean(id),
    staleTime: 10_000,
  })
}
