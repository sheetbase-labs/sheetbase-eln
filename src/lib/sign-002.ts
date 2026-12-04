import type { z } from 'zod'

import type { DataClient } from './data-client'
import { notebookDataClient } from './notebook-data'

type StoredJson = z.core.util.JSONType

type StoredRow = Record<string, StoredJson>

export interface RecordLockStateWire {
  id: string
  locked_at: string | null
  locked_by_revision_id: string | null
}

export interface TimelineEventWire {
  type:
    | 'change_event'
    | 'revision'
    | 'submission'
    | 'decision'
    | 'check'
    | 'signature'
    | 'comment'
  id: string

  seq: number | null

  ts: string

  title: string

  actorUserId: string | null

  [key: string]: StoredJson
}

export interface EvidenceExportWire {
  formatVersion: number
  exportedAt: string
  workspaceId: string
  revision: {
    id: string
    record_id: string
    reason: string
    structure_version: number
    metadata_version: number
    integrity_algorithm: string
    integrity_digest: string
    canonical_snapshot: StoredRow
    superseded_by_revision_id: string | null
    created_at: string
    created_by_user_id: string
  }

  submission: StoredRow | null

  decisions: StoredRow[]

  checkResults: StoredRow[]

  signatures: StoredRow[]

  comments: StoredRow[]
}

export interface CreateAmendmentResult {
  revisionId: string
  supersedesRevisionId: string | null
  recordId: string
  integrityDigest: string
  unlockedAt: string
}

export interface CreateAmendmentInput {
  recordId: string

  note?: string
}

export const sign002QueryKeys = {
  lockState: (recordId: string) =>
    ['sign-002', 'lock-state', recordId] as const,
  timeline: (recordId: string) => ['sign-002', 'timeline', recordId] as const,
  evidenceExport: (revisionId: string) =>
    ['sign-002', 'evidence-export', revisionId] as const,
}

export const sign002DataClient: DataClient = notebookDataClient

export function fetchRecordLockState(
  client: DataClient,
  recordId: string,
): Promise<RecordLockStateWire | null> {
  return client
    .list<RecordLockStateWire>(
      'records',
      `?id=eq.${recordId}&select=id,locked_at,locked_by_revision_id&limit=1`,
    )
    .then((rows) => (rows.length > 0 ? rows[0] : null))
}

export function fetchRecordTimeline(
  client: DataClient,
  recordId: string,
): Promise<TimelineEventWire[]> {
  return client.rpc<TimelineEventWire[]>('record_timeline', {
    p_record_id: recordId,
  })
}

export function createAmendment(
  client: DataClient,
  input: CreateAmendmentInput,
): Promise<CreateAmendmentResult> {
  return client.rpc('create_amendment', {
    p_record_id: input.recordId,
    p_note: input.note ?? null,
  })
}

export function isRecordLocked(
  record: { locked_at: string | null } | null | undefined,
): boolean {
  return Boolean(record && record.locked_at)
}

export const TIMELINE_TYPE_LABEL: Record<TimelineEventWire['type'], string> = {
  change_event: 'Change',
  revision: 'Revision',
  submission: 'Review',
  decision: 'Decision',
  check: 'Checks',
  signature: 'Signature',
  comment: 'Comment',
}
