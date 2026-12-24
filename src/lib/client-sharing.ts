import { statusIsIn } from '#/lib/workflow-words'
import type { DataClient } from '#/lib/data-client'
import type {
  ClientPortalProject,
  ClientPortalRecord,
} from '#/lib/client-portal'
import { listByIds } from '#/lib/chunk-ids'

export interface ClientSummary {
  id: string
  code: string
  name: string
  archivedAt?: string | null
}

export interface ClientShare {
  id: string
  clientId: string
  recordId: string
  sharedAt: string
}

export interface ShareableRecord {
  id: string
  identifier: string
  title: string
  kind: string
  status: string
}

export function isShareableStatus(kind: string, status: string): boolean {
  return statusIsIn(kind, status, 'done', ['approved'])
}

export const clientSharingKeys = {
  clients: (workspaceId: string) =>
    ['client-sharing', workspaceId, 'clients'] as const,
  clientsAll: (workspaceId: string) =>
    ['client-sharing', workspaceId, 'clients', 'all'] as const,
  shares: (clientId: string) => ['client-sharing', 'shares', clientId] as const,
  shareable: (workspaceId: string, clientId: string) =>
    ['client-sharing', workspaceId, 'shareable', clientId] as const,
  preview: (clientId: string) =>
    ['client-sharing', 'preview', clientId] as const,
}

export function validClientName(raw: string): string | null {
  const name = raw.trim()

  return name.length >= 1 && name.length <= 200 ? name : null
}

export async function fetchClientList(
  client: DataClient,
  workspaceId: string,
  includeArchived = false,
): Promise<ClientSummary[]> {
  const rows = await client.list<{
    id: string
    code: string
    name: string
    archived_at: string | null
  }>(
    'clients',
    `?workspace_id=eq.${encodeURIComponent(workspaceId)}${includeArchived ? '' : '&archived_at=is.null'}&select=id,code,name,archived_at&order=code.asc`,
  )

  return rows.map(({ archived_at, ...row }) => ({
    ...row,
    archivedAt: archived_at,
  }))
}

export async function renameClientOrganisation(
  client: DataClient,
  clientId: string,
  name: string,
): Promise<void> {
  const valid = validClientName(name)

  if (!valid) throw new Error('Enter a client name of up to 200 characters.')
  await client.rpc('rename_client', { p_client_id: clientId, p_name: valid })
}

export async function setClientArchived(
  client: DataClient,
  clientId: string,
  archived: boolean,
): Promise<void> {
  await client.rpc('set_client_archived', {
    p_client_id: clientId,
    p_archived: archived,
  })
}

export async function createClientOrganisation(
  client: DataClient,
  input: { workspaceId: string; name: string },
): Promise<ClientSummary> {
  const name = validClientName(input.name)

  if (!name) throw new Error('Enter a client name of up to 200 characters.')

  const row = await client.insert<ClientSummary | ClientSummary[]>('clients', {
    workspace_id: input.workspaceId,
    name,
  })

  const created = Array.isArray(row) ? row[0] : row

  return created
}

interface ShareWire {
  id: string
  client_id: string
  record_id: string
  shared_at: string
}

export async function fetchClientShares(
  client: DataClient,
  clientId: string,
): Promise<ClientShare[]> {
  const rows = await client.list<ShareWire>(
    'client_portal_shares',
    `?client_id=eq.${encodeURIComponent(clientId)}&select=id,client_id,record_id,shared_at&order=shared_at.desc`,
  )

  return rows.map((r) => ({
    id: r.id,
    clientId: r.client_id,
    recordId: r.record_id,
    sharedAt: r.shared_at,
  }))
}

export async function fetchShareableRecords(
  client: DataClient,
  workspaceId: string,
  clientId: string,
): Promise<ShareableRecord[]> {
  const rows = await client.list<ShareableRecord>(
    'records',
    `?workspace_id=eq.${encodeURIComponent(workspaceId)}&deleted_at=is.null&projects.client_id=eq.${encodeURIComponent(clientId)}&select=id,identifier,title,kind,status,projects!inner(client_id)&order=identifier_sort.asc&limit=500`,
  )

  return rows.filter((r) => isShareableStatus(r.kind, r.status))
}

export interface RecordSharing {
  recordStatus: string

  recordKind: string
  projectId: string | null
  clientId: string | null
  clientCode: string | null
  clientName: string | null

  autoShare: boolean
  sharedAt: string | null
  sharedByName: string | null
  canManage: boolean
}

interface RecordSharingWire {
  record_status: string
  project_id: string | null
  client_id: string | null
  client_code: string | null
  client_name: string | null
  auto_share: boolean | null
  shared_at: string | null
  shared_by_name: string | null
  can_manage: boolean | null
}

export const recordSharingKey = (recordId: string) =>
  ['client-sharing', 'record', recordId] as const

export async function fetchRecordSharing(
  client: DataClient,
  recordId: string,
): Promise<RecordSharing | null> {
  const rows = await client.rpc<RecordSharingWire[]>('record_client_sharing', {
    p_record_id: recordId,
  })

  const r = rows.at(0)

  if (!r) return null

  const kinds = await client.list<{ kind: string }>(
    'records',
    `?id=eq.${encodeURIComponent(recordId)}&select=kind`,
  )

  return {
    recordStatus: r.record_status,
    recordKind: kinds.at(0)?.kind ?? 'experiment',
    projectId: r.project_id,
    clientId: r.client_id,
    clientCode: r.client_code,
    clientName: r.client_name,
    autoShare: r.auto_share === true,
    sharedAt: r.shared_at,
    sharedByName: r.shared_by_name,
    canManage: r.can_manage === true,
  }
}

export async function fetchRecordsByIds(
  client: DataClient,
  ids: string[],
): Promise<ShareableRecord[]> {
  if (ids.length === 0) return []

  return listByIds(ids, (inList) =>
    client.list<ShareableRecord>(
      'records',
      `?id=in.(${inList})&select=id,identifier,title,kind,status`,
    ),
  )
}

export function unsharedRecords(
  records: ShareableRecord[],
  shares: ClientShare[],
): ShareableRecord[] {
  const shared = new Set(shares.map((s) => s.recordId))

  return records.filter((r) => !shared.has(r.id))
}

export async function shareRecordWithClient(
  client: DataClient,
  input: { clientId: string; recordId: string },
): Promise<void> {
  await client.rpc('share_record_with_client', {
    p_client_id: input.clientId,
    p_record_id: input.recordId,
  })
}

export async function unshareRecordWithClient(
  client: DataClient,
  input: { clientId: string; recordId: string },
): Promise<void> {
  await client.rpc('unshare_record_with_client', {
    p_client_id: input.clientId,
    p_record_id: input.recordId,
  })
}

interface PreviewRecordWire {
  record_id: string
  identifier: string
  title: string
  kind: string
  status: string
  project_id: string
  shared_at: string
  approved_at: string | null
  approved_by_name: string | null
}

interface PreviewProjectWire {
  project_id: string
  display_id: string | null
  title: string
  stage: string | null
  status: string
  modality: string | null
  lead_name: string | null
  last_update: string | null
  client_name: string
  client_code: string
}

export interface ClientPortalPreview {
  projects: ClientPortalProject[]
  records: ClientPortalRecord[]
}

export async function fetchClientPortalPreview(
  client: DataClient,
  clientId: string,
): Promise<ClientPortalPreview> {
  const [projects, records] = await Promise.all([
    client.rpc<PreviewProjectWire[]>('client_portal_preview_projects', {
      p_client_id: clientId,
    }),
    client.rpc<PreviewRecordWire[]>('client_portal_preview_records', {
      p_client_id: clientId,
    }),
  ])

  return {
    projects: projects.map((r) => ({
      projectId: r.project_id,
      displayId: r.display_id,
      title: r.title,
      stage: r.stage,
      status: r.status,
      modality: r.modality,
      leadName: r.lead_name,
      lastUpdate: r.last_update,
      clientName: r.client_name,
      clientCode: r.client_code,
    })),
    records: records.map((r) => ({
      recordId: r.record_id,
      identifier: r.identifier,
      title: r.title,
      kind: r.kind,
      status: r.status,
      projectId: r.project_id,
      sharedAt: r.shared_at,
      approvedAt: r.approved_at,
      approvedByName: r.approved_by_name,
    })),
  }
}
