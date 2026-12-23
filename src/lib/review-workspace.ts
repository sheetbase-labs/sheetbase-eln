import { z } from 'zod'

import { t } from '#/copy'
import type { DataClient } from './data-client'
import {
  fetchRevisionAnalysisResults,
  fetchRevisionSheetEvidence,
  notebookDataClient,
} from './notebook-data'
import { requestAnalysisRecording } from './analysis-results-record'
import type { RecordedAnalysis } from './analysis-results-record'
import { analysisResultsToRecord } from './frozen-sheet-analysis'
import type { RevisionWire } from './notebook-data'
import type { CanonicalRevisionEnvelope } from './revision-diff'
import type { ReviewSubmissionWire } from './reviews'
import { sheetEvidenceFromRevisionRows } from './sheet-evidence'
import type { FrozenSheetEvidence } from './sheet-evidence'

export interface ReviewDecisionWire {
  id: string
  workspace_id: string
  submission_id: string
  revision_id: string
  record_id: string
  decision: 'request_changes' | 'reject' | 'approve' | 'withdraw'
  note: string | null
  revision_integrity_digest: string
  actor_user_id: string
  actor_session_id: string
  actor_role: string
  created_at: string
}

export interface RevisionOptionWire {
  id: string
  record_id: string
  reason: string
  integrity_digest: string
  superseded_by_revision_id: string | null
  created_at: string
  created_by_user_id: string
}

export type ReviewDecisionKind =
  'request_changes' | 'reject' | 'approve' | 'withdraw'

export const DECISION_NEXT_STATE: Record<ReviewDecisionKind, string> = {
  request_changes: 'returned',
  reject: 'rejected',
  approve: 'approved',
  withdraw: 'withdrawn',
}

export interface ReviewDecisionResult {
  submissionId: string
  revisionId: string
  decision: ReviewDecisionKind
  state: string
  decisionId: string
  createdAt: string
}

export const reviewWorkspaceQueryKeys = {
  submissionForRevision: (revisionId: string) =>
    ['rev-007', 'submission-for-revision', revisionId] as const,
  revision: (revisionId: string) =>
    ['rev-007', 'revision', revisionId] as const,
  revisionOptions: (recordId: string) =>
    ['rev-007', 'revision-options', recordId] as const,
  decisions: (submissionId: string) =>
    ['rev-007', 'decisions', submissionId] as const,
}

export const reviewWorkspaceDataClient: DataClient = notebookDataClient

export function fetchReviewSubmissionByRevision(
  client: DataClient,
  revisionId: string,
): Promise<ReviewSubmissionWire | null> {
  return client
    .list<ReviewSubmissionWire>(
      'review_submissions',
      `?revision_id=eq.${revisionId}&limit=1`,
    )
    .then((rows) => (rows.length > 0 ? rows[0] : null))
}

const snapshotBlocksSchema = z.looseObject({
  blocks: z.array(z.unknown()).catch([]),
})

function snapshotBlocks(
  snapshot: RevisionWire['canonical_snapshot'],
): unknown[] {
  const parsed = snapshotBlocksSchema.safeParse(snapshot)

  return parsed.success ? parsed.data.blocks : []
}

type RevisionRow = RevisionWire & {
  frozenSheetEvidence: FrozenSheetEvidence[]
  analysisResults: RecordedAnalysis[]
  analysisRecordingFailed: boolean
}

export async function fetchRevisionRow(
  client: DataClient,
  revisionId: string,
): Promise<RevisionRow | null> {
  const rows = await client.list<RevisionWire>(
    'revisions',
    `?id=eq.${revisionId}&limit=1`,
  )

  if (rows.length === 0) return null
  const evidence = await fetchRevisionSheetEvidence(client, revisionId)

  const frozenSheetEvidence = [
    ...sheetEvidenceFromRevisionRows(evidence).values(),
  ]

  let analysisResults = await fetchRevisionAnalysisResults(client, revisionId)

  // The numbers are recorded at submission. A revision that has none yet, such
  // as one submitted before this existed, gets them the first time it is read.
  const missing = analysisResultsToRecord(
    snapshotBlocks(rows[0].canonical_snapshot),
    frozenSheetEvidence,
    new Set(analysisResults.map((row) => row.block_id)),
  )

  let analysisRecordingFailed = false

  if (missing.length > 0) {
    analysisRecordingFailed = !(await requestAnalysisRecording(
      revisionId,
    ).catch(() => false))
    analysisResults = await fetchRevisionAnalysisResults(client, revisionId)
  }

  return {
    ...rows[0],
    frozenSheetEvidence,
    analysisResults,
    analysisRecordingFailed,
  }
}

export function fetchRevisionOptionsForRecord(
  client: DataClient,
  recordId: string,
): Promise<RevisionOptionWire[]> {
  return client.list<RevisionOptionWire>(
    'revisions',
    `?record_id=eq.${recordId}&order=created_at.desc&select=id,record_id,reason,integrity_digest,superseded_by_revision_id,created_at,created_by_user_id`,
  )
}

export function fetchReviewDecisions(
  client: DataClient,
  submissionId: string,
): Promise<ReviewDecisionWire[]> {
  return client.list<ReviewDecisionWire>(
    'review_decisions',
    `?submission_id=eq.${submissionId}&order=created_at.asc`,
  )
}

const canonicalEntitySchema = z.looseObject({ id: z.string() })

const canonicalRecordSchema = z.record(z.string(), z.json())

const canonicalEnvelopeSchema = z.looseObject({
  formatVersion: z.number(),
  record: canonicalRecordSchema,
  blocks: z.array(canonicalEntitySchema),
  links: z.array(canonicalEntitySchema),
  scientificTables: z.array(canonicalEntitySchema),
  formulas: z.array(canonicalEntitySchema),
  files: z.array(canonicalEntitySchema),
  sheetEvidence: z.array(z.custom<FrozenSheetEvidence>()).optional(),
})

export function toCanonicalEnvelope(
  revision: RevisionWire & {
    frozenSheetEvidence?: FrozenSheetEvidence[]
    analysisResults?: RecordedAnalysis[]
    analysisRecordingFailed?: boolean
  },
): CanonicalRevisionEnvelope {
  const parsed = canonicalEnvelopeSchema.safeParse(revision.canonical_snapshot)

  if (parsed.success) {
    const envelope: CanonicalRevisionEnvelope = { ...parsed.data }

    if (revision.frozenSheetEvidence?.length)
      envelope.sheetEvidence = revision.frozenSheetEvidence

    if (revision.analysisResults?.length)
      envelope.analysisResults = revision.analysisResults

    if (revision.analysisRecordingFailed)
      envelope.analysisRecordingFailed = true

    return envelope
  }

  return {
    formatVersion: 0,
    record: revision.metadata_snapshot,
    blocks: revision.block_snapshot,
    links: [],
    scientificTables: [],
    formulas: [],
    files: [],
  }
}

export interface ReviewDecisionInput {
  submissionId: string
  note?: string

  expectedState?: string

  expectedRevisionDigest: string
}

function decide(
  client: DataClient,
  rpc: string,
  input: ReviewDecisionInput,
): Promise<ReviewDecisionResult> {
  return client.rpc(rpc, {
    p_submission_id: input.submissionId,
    p_note: input.note ?? null,
    p_expected_state: input.expectedState ?? 'submitted',
    p_expected_revision_digest: input.expectedRevisionDigest,
  })
}

export function requestChangesOnReview(
  client: DataClient,
  input: ReviewDecisionInput,
): Promise<ReviewDecisionResult> {
  return decide(client, 'request_changes_on_review', input)
}

export function rejectReview(
  client: DataClient,
  input: ReviewDecisionInput,
): Promise<ReviewDecisionResult> {
  return decide(client, 'reject_review', input)
}

export function approveReview(
  client: DataClient,
  input: ReviewDecisionInput,
): Promise<ReviewDecisionResult> {
  return decide(client, 'approve_review', input)
}

export function withdrawReview(
  client: DataClient,
  input: ReviewDecisionInput,
): Promise<ReviewDecisionResult> {
  return decide(client, 'withdraw_review', input)
}

export interface ReviewActionPermission {
  canReview: boolean

  canWithdraw: boolean

  reviewBlockedReason: ReviewBlockedReason | null

  withdrawBlockedReason: ReviewBlockedReason | null
}

export type ReviewBlockedReason =
  'not_active' | 'superseded' | 'not_assigned_reviewer' | 'not_submitter'

export interface ReviewActionContext {
  state: string
  supersededByRevisionId: string | null
  assignedReviewerUserIds: string[]
  submittedByUserId: string
  currentUserId: string
}

export function deriveReviewActionPermission(
  ctx: ReviewActionContext,
): ReviewActionPermission {
  const isActive = ctx.state === 'submitted'
  const isSuperseded = ctx.supersededByRevisionId !== null

  const isAssignedReviewer = ctx.assignedReviewerUserIds.includes(
    ctx.currentUserId,
  )

  const isSubmitter = ctx.submittedByUserId === ctx.currentUserId

  function reviewReason(): ReviewBlockedReason | null {
    if (!isActive) return 'not_active'

    if (isSuperseded) return 'superseded'

    if (!isAssignedReviewer) return 'not_assigned_reviewer'

    return null
  }

  function withdrawReason(): ReviewBlockedReason | null {
    if (!isActive) return 'not_active'

    if (isSuperseded) return 'superseded'

    if (!isSubmitter) return 'not_submitter'

    return null
  }

  const reviewBlockedReason = reviewReason()
  const withdrawBlockedReason = withdrawReason()

  return {
    canReview: reviewBlockedReason === null,
    canWithdraw: withdrawBlockedReason === null,
    reviewBlockedReason,
    withdrawBlockedReason,
  }
}

export function blockedReasonLabel(reason: ReviewBlockedReason): string {
  switch (reason) {
    case 'not_active':
      return t('projects.reviewWorkspace.thisReviewIsNoLonger')
    case 'superseded':
      return t('projects.reviewWorkspace.thisRevisionHasBeenSuperseded')
    case 'not_assigned_reviewer':
      return t('projects.reviewWorkspace.youAreNotAnAssigned')
    case 'not_submitter':
      return t('projects.reviewWorkspace.onlyTheOriginalSubmitterMay')
  }
}

export const DECISION_CONSEQUENCE: Record<ReviewDecisionKind, string> = {
  request_changes: t('projects.reviewWorkspace.returnsTheSubmissionToThe'),
  reject: t('projects.reviewWorkspace.closesTheReviewAsRejected'),
  approve: t('projects.reviewWorkspace.approvesTheRevisionThisIs'),
  withdraw: t('projects.reviewWorkspace.withdrawsTheSubmissionFromReview'),
}
