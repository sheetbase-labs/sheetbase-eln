import { z } from 'zod'
import { DataClientError } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import { updateRecordModelFieldValues } from '#/lib/model-fields'
import type { ModelFieldRecordValues } from '#/lib/model-fields'
import { placeSample } from '#/lib/sample-placement'
import { t } from '#/copy'

export const BULK_LIMIT = 200

export interface BulkTarget {
  id: string
  kind: string
  identifier: string
  title: string
  status: string
  projectId: string | null
  metadataVersion: number
  archived: boolean
  locked: boolean
  hasLocation: boolean
}

export interface BulkFailure {
  id: string
  identifier: string
  message: string
}

export interface BulkOutcome {
  doneIds: string[]

  /** Set when the change was handed to the background worker instead. */
  queued?: { taskId: string; count: number; subject: string }

  done: string[]
  failed: BulkFailure[]
}

interface TargetWire {
  id: string
  kind: string
  identifier: string
  title: string
  status: string
  project_id: string | null
  metadata_version: number
  archived_at: string | null
  locked_at: string | null
  properties: ModelFieldRecordValues['customFields'] | null
}

function idChunks(ids: readonly string[]): string[][] {
  const chunks: string[][] = []

  for (let i = 0; i < ids.length; i += 50) chunks.push(ids.slice(i, i + 50))

  return chunks
}

export async function fetchBulkTargets(
  client: DataClient,
  ids: readonly string[],
): Promise<BulkTarget[]> {
  const rows = (
    await Promise.all(
      idChunks(ids).map((chunk) =>
        client.list<TargetWire>(
          'records',
          `?id=in.(${chunk.join(',')})&deleted_at=is.null&select=id,kind,identifier,title,status,project_id,metadata_version,archived_at,locked_at,properties`,
        ),
      ),
    )
  ).flat()

  const order = new Map(ids.map((id, index) => [id, index]))

  return rows
    .map((row) => ({
      id: row.id,
      kind: row.kind,
      identifier: row.identifier,
      title: row.title,
      status: row.status,
      projectId: row.project_id,
      metadataVersion: row.metadata_version,
      archived: row.archived_at !== null,
      locked: row.locked_at !== null,
      hasLocation: Boolean(
        z.string().safeParse(row.properties?.storageLocation).data?.trim(),
      ),
    }))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
}

export function describeBulkError(cause: unknown): string {
  if (cause instanceof DataClientError) {
    switch (cause.code) {
      case 'SB001':
        return t('library.bulk.errors.changed')
      case 'SB004':
        return t('library.bulk.errors.archived')
      case 'SB011':
        return t('library.bulk.errors.locked')
      case 'SB157':
        return t('library.bulk.errors.inReview')
      case 'SB109':
        return t('library.bulk.errors.draftOnly')
      case '42501':
        return t('library.bulk.errors.noAccess')
      case '22023':
        return cause.message
      default:
        return cause.message || t('library.bulk.errors.generic')
    }
  }

  return cause instanceof Error && cause.message
    ? cause.message
    : t('library.bulk.errors.generic')
}

export async function runBulk<Result>(
  targets: readonly BulkTarget[],
  act: (target: BulkTarget) => Promise<Result>,
  skip?: (target: BulkTarget) => string | null,
): Promise<BulkOutcome> {
  const outcome: BulkOutcome = { doneIds: [], done: [], failed: [] }
  let next = 0

  const worker = async () => {
    while (next < targets.length) {
      const target = targets[next++]
      const reason = skip?.(target) ?? null

      if (reason) {
        outcome.failed.push({
          id: target.id,
          identifier: target.identifier,
          message: reason,
        })
        continue
      }

      try {
        await act(target)
        outcome.doneIds.push(target.id)
        outcome.done.push(target.identifier)
      } catch (error) {
        outcome.failed.push({
          id: target.id,
          identifier: target.identifier,
          message: describeBulkError(error),
        })
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, worker))

  return outcome
}

const alreadyArchived = (target: BulkTarget) =>
  target.archived ? t('library.bulk.errors.alreadyArchived') : null

const isLocked = (target: BulkTarget) =>
  target.locked ? t('library.bulk.errors.locked') : null

const isArchived = (target: BulkTarget) =>
  target.archived ? t('library.bulk.errors.archived') : null

export function bulkArchive(
  client: DataClient,
  targets: readonly BulkTarget[],
  notes?: string,
): Promise<BulkOutcome> {
  return runBulk(
    targets,
    (target) =>
      target.kind === 'sample'
        ? client.rpc('archive_sample', {
            p_record_id: target.id,
            p_expected_metadata_version: target.metadataVersion,
            p_notes: notes ?? null,
          })
        : client.rpc('archive_record', {
            p_record_id: target.id,
            p_expected_metadata_version: target.metadataVersion,
          }),
    (target) => alreadyArchived(target) ?? isLocked(target),
  )
}

const notArchived = (target: BulkTarget) =>
  target.archived ? null : t('library.bulk.errors.notArchived')

export function bulkRestore(
  client: DataClient,
  targets: readonly BulkTarget[],
  notes?: string,
): Promise<BulkOutcome> {
  return runBulk(
    targets,
    (target) =>
      target.kind === 'sample'
        ? client.rpc('restore_sample', {
            p_record_id: target.id,
            p_expected_metadata_version: target.metadataVersion,
            p_notes: notes ?? null,
          })
        : client.rpc('restore_record', {
            p_record_id: target.id,
            p_expected_metadata_version: target.metadataVersion,
          }),
    notArchived,
  )
}

export function bulkMoveToProject(
  client: DataClient,
  targets: readonly BulkTarget[],
  projectId: string,
): Promise<BulkOutcome> {
  return runBulk(
    targets,
    (target) =>
      client.rpc('move_record_to_project', {
        p_record_id: target.id,
        p_project_id: projectId,
        p_expected_metadata_version: target.metadataVersion,
      }),
    (target) =>
      target.projectId === projectId
        ? t('library.bulk.errors.alreadyThere')
        : isArchived(target),
  )
}

export function bulkMoveToLocation(
  client: DataClient,
  targets: readonly BulkTarget[],
  location: string,
): Promise<BulkOutcome> {
  return runBulk(
    targets,
    (target) =>
      placeSample(client, {
        recordId: target.id,
        choice: { kind: 'text', text: location },
        hasLocation: target.hasLocation,
        expectedMetadataVersion: target.metadataVersion,
      }),
    isArchived,
  )
}

export function bulkAssign(
  client: DataClient,
  targets: readonly BulkTarget[],
  userId: string | null,
): Promise<BulkOutcome> {
  return runBulk(
    targets,
    (target) =>
      client.rpc('assign_record', {
        p_record_id: target.id,
        p_expected_metadata_version: target.metadataVersion,
        p_assignee_user_id: userId,
      }),
    isArchived,
  )
}

export function bulkSetField(
  client: DataClient,
  targets: readonly BulkTarget[],
  fieldName: string,
  value: ModelFieldRecordValues['customFields'][string],
): Promise<BulkOutcome> {
  return runBulk(
    targets,
    (target) =>
      updateRecordModelFieldValues(client, target.id, target.metadataVersion, {
        [fieldName]: value,
      }),
    (target) =>
      target.archived ? t('library.bulk.errors.archived') : isLocked(target),
  )
}

export interface BulkLabelRecord {
  id: string
  kind: string
  identifier: string
  title: string
  metadataVersion: number
  createdAt: string
  properties: ModelFieldRecordValues['customFields'] | null
  customFields: ModelFieldRecordValues['customFields'] | null
}

interface LabelWire {
  id: string
  kind: string
  identifier: string
  title: string
  metadata_version: number
  created_at: string
  properties: ModelFieldRecordValues['customFields'] | null
  custom_fields: ModelFieldRecordValues['customFields'] | null
}

export async function fetchBulkLabelRecords(
  client: DataClient,
  ids: readonly string[],
): Promise<BulkLabelRecord[]> {
  const rows = (
    await Promise.all(
      idChunks(ids).map((chunk) =>
        client.list<LabelWire>(
          'records',
          `?id=in.(${chunk.join(',')})&deleted_at=is.null&select=id,kind,identifier,title,metadata_version,created_at,properties,custom_fields`,
        ),
      ),
    )
  ).flat()

  const order = new Map(ids.map((id, index) => [id, index]))

  return rows
    .map((row) => ({
      id: row.id,
      kind: row.kind,
      identifier: row.identifier,
      title: row.title,
      metadataVersion: row.metadata_version,
      createdAt: row.created_at,
      properties: row.properties,
      customFields: row.custom_fields,
    }))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
}
