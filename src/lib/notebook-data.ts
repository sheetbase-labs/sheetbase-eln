import {
  recordedAnalysisWire,
  requestAnalysisRecording,
} from './analysis-results-record'
import { toJson } from '#/lib/json'
import { z } from 'zod'

import { createDataClient } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import type { JsonObject } from '#/lib/workspace-admin'
import { recordKindName } from '#/lib/record-kind-names'
import { formatAgo, formatDate as formatSharedDate } from '#/lib/format-date'

export const notebookBlockPayloadSchema = z.record(z.string(), z.json())

export type NotebookBlockPayload = z.infer<typeof notebookBlockPayloadSchema>

export function parseNotebookBlockPayload<Value>(
  value: Value,
): NotebookBlockPayload {
  return notebookBlockPayloadSchema.parse(toJson(value))
}

export interface ProjectWire {
  id: string
  workspace_id: string
  key: string
  title: string
  status: string
  created_at: string
  updated_at: string
  archived_at: string | null
}

export interface FolderWire {
  id: string
  project_id: string
  parent_id: string | null
  identifier: string
  name: string
  archived_at: string | null
}

export interface RecordWire {
  id: string
  workspace_id: string
  project_id: string | null
  folder_id: string | null
  kind: string
  identifier: string
  title: string
  status: string
  tags: string[] | null
  structure_version: number
  metadata_version: number
  created_at: string
  updated_at: string
  archived_at: string | null
  deleted_at: string | null
  created_by_user_id: string
  updated_by_user_id: string | null

  properties: JsonObject | null

  custom_fields?: JsonObject | null

  locked_at: string | null
  locked_by_revision_id: string | null
  source_notebook_template_version_id?: string | null
}

export interface BlockWire {
  id: string
  record_id: string
  type: string

  payload: JsonObject
  payload_schema_version: number
  order: number
  version: number

  part_id?: string | null
  created_at: string
  updated_at: string
}

export interface RecordLinkWire {
  id: string
  source_record_id: string
  target_record_id: string | null
  target_kind: string
  target_identifier: string
  link_type: string
  created_at: string

  created_by_user_id?: string | null
}

export interface FileObjectWire {
  id: string
  workspace_id: string
  record_id: string
  storage_key: string
  display_name: string
  media_type: string
  byte_size: string
  checksum: string | null

  status: FileObjectSummary['status']
  status_reason: string | null
  version: number
}

export interface FileObjectSummary {
  recordId: string
  displayName: string
  mediaType: string
  byteSize: number
  status: 'active' | 'quarantined' | 'deleted' | 'missing'
  statusReason: string | null
  version: number
}

export interface Project {
  id: string
  key: string
  title: string
  status: string
  createdAt: string
  updatedAt: string | null
  archivedAt: string | null
}

export interface ProjectFolder {
  id: string
  projectId: string
  parentId: string | null
  identifier: string
  name: string
}

export interface NotebookRecord {
  id: string
  projectId: string | null
  folderId?: string | null
  kind: string
  identifier: string
  title: string
  status: string
  tags: string[]
  structureVersion: number
  metadataVersion: number
  createdAt: string
  updatedAt: string
  archivedAt: string | null
  deletedAt: string | null
  createdByUserId: string
  updatedByUserId: string | null

  properties: JsonObject

  customFields?: JsonObject

  lockedAt: string | null
  lockedByRevisionId: string | null
  sourceNotebookTemplateVersionId?: string | null
}

export interface NotebookBlock {
  id: string
  recordId: string
  type: string

  payload: NotebookBlockPayload
  payloadSchemaVersion: number
  order: number
  version: number

  partId?: string | null
}

export interface NotebookLink {
  id: string
  sourceRecordId: string
  targetRecordId: string | null
  targetKind: string
  targetIdentifier: string
  linkType: string

  createdAt: string

  createdByUserId: string | null
}

export function toProject(row: ProjectWire): Project {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  }
}

export function toProjectFolder(row: FolderWire): ProjectFolder {
  return {
    id: row.id,
    projectId: row.project_id,
    parentId: row.parent_id,
    identifier: row.identifier,
    name: row.name,
  }
}

export function toRecord(row: RecordWire): NotebookRecord {
  return {
    id: row.id,
    projectId: row.project_id,
    folderId: row.folder_id,
    kind: row.kind,
    identifier: row.identifier,
    title: row.title,
    status: row.status,
    tags: row.tags ?? [],
    structureVersion: row.structure_version,
    metadataVersion: row.metadata_version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
    deletedAt: row.deleted_at,
    createdByUserId: row.created_by_user_id,
    updatedByUserId: row.updated_by_user_id,
    properties: row.properties ?? {},
    customFields: row.custom_fields ?? {},
    lockedAt: row.locked_at ?? null,
    lockedByRevisionId: row.locked_by_revision_id ?? null,
    sourceNotebookTemplateVersionId:
      row.source_notebook_template_version_id ?? null,
  }
}

export function toBlock(row: BlockWire): NotebookBlock {
  return {
    id: row.id,
    recordId: row.record_id,
    type: row.type,
    payload: row.payload,
    payloadSchemaVersion: row.payload_schema_version,
    order: row.order,
    version: row.version,
    partId: row.part_id ?? null,
  }
}

export function toLink(row: RecordLinkWire): NotebookLink {
  return {
    id: row.id,
    sourceRecordId: row.source_record_id,
    targetRecordId: row.target_record_id,
    targetKind: row.target_kind,
    targetIdentifier: row.target_identifier,
    linkType: row.link_type,
    createdAt: row.created_at,
    createdByUserId: row.created_by_user_id ?? null,
  }
}

export function toFileObjectSummary(row: FileObjectWire): FileObjectSummary {
  return {
    recordId: row.record_id,
    displayName: row.display_name,
    mediaType: row.media_type,
    byteSize: Number(row.byte_size),
    status: row.status,
    statusReason: row.status_reason,
    version: row.version,
  }
}

export interface ChangeEventRecordWire {
  id: string
  entity_type: string
  entity_uuid: string
  operation: string
  record_id: string | null
  actor_user_id: string | null

  payload: JsonObject
  created_at: string
}

export interface RecordActivityItem {
  id: string
  operation: string
  entityType: string
  actorUserId: string | null
  createdAt: string

  payload: JsonObject
}

export function toRecordActivityItem(
  row: ChangeEventRecordWire,
): RecordActivityItem {
  return {
    id: row.id,
    operation: row.operation,
    entityType: row.entity_type,
    actorUserId: row.actor_user_id,
    createdAt: row.created_at,
    payload: row.payload,
  }
}

export const notebookDataClient: DataClient = createDataClient()

export function fetchProject(client: DataClient, projectId: string) {
  return client
    .list<ProjectWire>('projects', `?id=eq.${projectId}`)
    .then((rows) => (rows.length > 0 ? toProject(rows[0]) : null))
}

export function fetchRecordsForProject(client: DataClient, projectId: string) {
  return client
    .list<RecordWire>(
      'records',
      `?project_id=eq.${projectId}&order=created_at.desc&archived_at=is.null&deleted_at=is.null&select=id,workspace_id,project_id,folder_id,kind,identifier,title,status,tags,structure_version,metadata_version,created_at,updated_at,archived_at,deleted_at,created_by_user_id,updated_by_user_id,locked_at,locked_by_revision_id`,
    )
    .then((rows) => rows.map(toRecord))
}

export function fetchFoldersForProject(client: DataClient, projectId: string) {
  return client
    .list<FolderWire>(
      'folders',
      `?project_id=eq.${projectId}&archived_at=is.null&order=name.asc&select=id,project_id,parent_id,identifier,name,archived_at`,
    )
    .then((rows) => rows.map(toProjectFolder))
}

export function fetchRecord(client: DataClient, recordId: string) {
  return client
    .list<RecordWire>('records', `?id=eq.${recordId}`)
    .then((rows) => (rows.length > 0 ? toRecord(rows[0]) : null))
}

export function fetchBlocksForRecord(client: DataClient, recordId: string) {
  return client
    .list<BlockWire>('blocks', `?record_id=eq.${recordId}&order=order.asc`)
    .then((rows) => rows.map(toBlock))
}

export function fetchLinksForRecord(client: DataClient, recordId: string) {
  return client
    .list<RecordLinkWire>(
      'record_links',
      `?source_record_id=eq.${recordId}&order=created_at.asc`,
    )
    .then((rows) => rows.map(toLink))
}

export function fetchChangeEventsForRecord(
  client: DataClient,
  recordId: string,
) {
  return client
    .list<ChangeEventRecordWire>(
      'change_events',
      `?record_id=eq.${recordId}&order=created_at.desc&limit=25&select=id,entity_type,entity_uuid,operation,record_id,actor_user_id,payload,created_at`,
    )
    .then((rows) => rows.map(toRecordActivityItem))
}

export function fetchFileObjectByRecordId(
  client: DataClient,
  fileRecordId: string,
) {
  return client
    .list<FileObjectWire>(
      'file_objects',
      `?record_id=eq.${fileRecordId}&select=id,workspace_id,record_id,storage_key,display_name,media_type,byte_size,checksum,status,status_reason,version&order=version.desc&limit=1`,
    )
    .then((rows) => (rows.length > 0 ? toFileObjectSummary(rows[0]) : null))
}

export function fetchFileObjectsByRecordIds(
  client: DataClient,
  fileRecordIds: string[],
): Promise<Map<string, FileObjectSummary>> {
  if (fileRecordIds.length === 0) return Promise.resolve(new Map())

  const filter = fileRecordIds
    .map((id) => `eq.${encodeURIComponent(id)}`)
    .join(',')

  return client
    .list<FileObjectWire>(
      'file_objects',
      `?record_id=in.(${filter})&select=id,workspace_id,record_id,storage_key,display_name,media_type,byte_size,checksum,status,status_reason,version`,
    )
    .then((rows) => {
      const map = new Map<string, FileObjectSummary>()

      for (const row of rows) map.set(row.record_id, toFileObjectSummary(row))

      return map
    })
}

export const notebookQueryKeys = {
  projectsList: () => ['projects'] as const,
  project: (projectId: string) => ['notebook', 'project', projectId] as const,
  folders: (projectId: string) => ['notebook', 'folders', projectId] as const,
  records: (projectId: string) => ['notebook', 'records', projectId] as const,
  record: (recordId: string) => ['notebook', 'record', recordId] as const,
  blocks: (recordId: string) => ['notebook', 'blocks', recordId] as const,
  links: (recordId: string) => ['notebook', 'links', recordId] as const,
  revisions: (recordId: string) => ['notebook', 'revisions', recordId] as const,
  activity: (recordId: string) => ['notebook', 'activity', recordId] as const,
  fileObject: (fileRecordId: string) =>
    ['notebook', 'file-object', fileRecordId] as const,
  fileObjects: (fileRecordIds: readonly string[]) =>
    ['notebook', 'file-objects', fileRecordIds.join(',')] as const,

  revision: (revisionId: string) =>
    ['overview', 'revision', revisionId] as const,
  review: (recordId: string) => ['notebook', 'review', recordId] as const,
}

interface RecordKindLabels {
  [kind: string]: string | undefined
}

export const RECORD_KIND_LABELS: RecordKindLabels = {
  experiment: 'Experiment',
  protocol_template: 'Protocol template',
  report: 'Report',
  notebook_template: 'Notebook template',
  sample: 'Sample',
  material: 'Material',
  file: 'File',
  study: 'Study',

  dataset: 'Dataset',
  sheet_instance: 'Sheet instance',
}

export function recordKindLabel(kind: string): string {
  return RECORD_KIND_LABELS[kind] ?? recordKindName(kind)
}

export function statusDomainForKind(
  kind: string,
): 'experiment' | 'sample' | 'material' | 'protocol' | 'notebook_template' {
  switch (kind) {
    case 'sample':
      return 'sample'
    case 'material':
      return 'material'
    case 'protocol_template':
      return 'protocol'
    case 'notebook_template':
      return 'notebook_template'
    default:
      return 'experiment'
  }
}

export function formatRelativeTime(iso: string | null | undefined): string {
  return formatAgo(iso)
}

export function formatDate(iso: string | null | undefined): string {
  return formatSharedDate(iso)
}

export function formatNotebookDateTime(
  iso: string | null | undefined,
  options: { zone?: boolean } = {},
): string {
  return formatSharedDate(iso, { time: true, zone: options.zone })
}

export interface RevisionWire {
  id: string
  workspace_id?: string
  record_id: string
  structure_version: number
  metadata_version: number

  metadata_snapshot: JsonObject
  block_snapshot: Array<{
    id: string
    type: string

    payload: JsonObject
    payload_schema_version: number
    order: number
    version: number
  }>

  canonical_snapshot?: JsonObject
  integrity_algorithm?: 'sha256'
  integrity_digest?: string
  reason: string
  superseded_by_revision_id: string | null
  created_at: string
  created_by_user_id: string
}

export interface SubmissionDigestPreview {
  recordId: string
  sourceDigest: string
  structureVersion: number
  metadataVersion: number
  calculationInputRevision: number
}

export interface SubmitRecordRevisionInput {
  recordId: string
  expectedSourceDigest: string
  workflowDefinitionKey: string
  workflowDefinitionVersion: number
  reviewerUserIds: string[]
  idempotencyKey: string

  dueAt?: string | null
  authorSigningToken?: string
  authorConfirmationPhrase?: string
}

export interface SubmitRecordRevisionResult {
  revision: { id: string; integrityDigest: string }
  submission: { id: string; state: 'submitted' }
  idempotent: boolean
}

export interface ReviewWorkflowWire {
  definition_key: string
  version: number
  requires_signature: boolean
}

export function fetchAvailableReviewWorkflows(
  client: DataClient,
): Promise<ReviewWorkflowWire[]> {
  return client.rpc('available_review_workflows', {})
}

export function previewSubmissionDigest(
  client: DataClient,
  recordId: string,
): Promise<SubmissionDigestPreview> {
  return client.rpc('preview_submission_digest', { p_record_id: recordId })
}

export async function submitRecordRevision(
  client: DataClient,
  input: SubmitRecordRevisionInput,
): Promise<SubmitRecordRevisionResult> {
  const unsigned = {
    p_record_id: input.recordId,
    p_expected_source_digest: input.expectedSourceDigest,
    p_workflow_definition_key: input.workflowDefinitionKey,
    p_workflow_definition_version: input.workflowDefinitionVersion,
    p_reviewer_user_ids: input.reviewerUserIds,
    p_confirmed: true,
    p_idempotency_key: input.idempotencyKey,
    p_due_at: input.dueAt ?? null,
  }

  const submitted = await client.rpc<SubmitRecordRevisionResult>(
    'submit_record_revision',
    z.record(z.string(), z.json()).parse(
      input.authorSigningToken
        ? {
            ...unsigned,
            p_author_signing_token: input.authorSigningToken,
            p_author_confirmation_phrase:
              input.authorConfirmationPhrase ?? null,
          }
        : unsigned,
    ),
  )

  // The server works out and records the numbers of the notebook's sheet
  // analyses now, from the sheet frozen with this revision. If that fails the
  // review tries again and says so.
  await requestAnalysisRecording(submitted.revision.id).catch(() => false)

  return submitted
}

export function fetchRevision(client: DataClient, revisionId: string) {
  return client
    .list<RevisionWire>('revisions', `?id=eq.${revisionId}&limit=1`)
    .then((rows) => (rows.length > 0 ? rows[0] : null))
}

export function fetchRevisionsForRecord(client: DataClient, recordId: string) {
  return client.list<RevisionWire>(
    'revisions',
    `?record_id=eq.${encodeURIComponent(recordId)}&select=id,record_id,structure_version,metadata_version,reason,created_at,created_by_user_id,integrity_digest&order=created_at.desc,id.desc&limit=100`,
  )
}

export function fetchLatestRevisionForRecord(
  client: DataClient,
  recordId: string,
) {
  return client
    .list<RevisionWire>(
      'revisions',
      `?record_id=eq.${encodeURIComponent(recordId)}&order=created_at.desc,id.desc&limit=1`,
    )
    .then((rows) => (rows.length > 0 ? rows[0] : null))
}

export type RevisionSheetEvidenceWire = {
  block_id: string
  instance_id: string
  instance_revision: number | string
  source_definition_version_id: string | null

  instance_state: JsonObject | null
  dataset_versions: unknown
  composed_grid: unknown
}

export function fetchRevisionAnalysisResults(
  client: DataClient,
  revisionId: string,
) {
  return client
    .list<unknown>(
      'revision_analysis_results',
      `?revision_id=eq.${encodeURIComponent(revisionId)}&select=block_id,status,result,limits,engine_version,error,added_after_submission,created_at`,
    )
    .then((rows) => rows.map((row) => recordedAnalysisWire.parse(row)))
}

export function fetchRevisionSheetEvidence(
  client: DataClient,
  revisionId: string,
) {
  return client.list<RevisionSheetEvidenceWire>(
    'revision_sheet_evidence',
    `?revision_id=eq.${encodeURIComponent(revisionId)}&select=block_id,instance_id,instance_revision,source_definition_version_id,instance_state,dataset_versions,composed_grid`,
  )
}

export function updateRecordProperties(
  client: DataClient,
  recordId: string,

  properties: JsonObject,
) {
  return client.patch<Pick<RecordWire, 'id' | 'properties'>>(
    'records',
    `?id=eq.${recordId}&select=id,properties`,
    { properties },
  )
}
