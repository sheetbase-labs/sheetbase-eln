import type { DataClient } from './data-client'

export type CheckSeverity = 'blocking' | 'warning' | 'informational'

export type CheckCategory =
  'completeness' | 'schema' | 'formula' | 'stale-result' | 'required-link'

export type CheckRuleType =
  | 'completeness-title'
  | 'min-count'
  | 'schema-valid-columns'
  | 'formula-supported'
  | 'formula-no-stale'
  | 'required-links'

export interface CheckRule {
  type: CheckRuleType
  path?: string
  minCount?: number
  linkTypes?: string[]
}

export interface CheckDefinitionItem {
  key: string
  category: CheckCategory
  severity: CheckSeverity
  label: string
  rule: CheckRule
}

export interface CheckDefinition {
  checks: CheckDefinitionItem[]
}

export type CheckItemStatus = 'pass' | 'fail'

export interface CheckItemResult {
  key: string
  category: CheckCategory
  severity: CheckSeverity
  label: string
  status: CheckItemStatus
  // oxlint-disable-next-line anti-slop/no-unsafe-dictionary-type -- A check's evidence is arbitrary JSON written by its check definition and rendered generically (cycles included); it is produced evidence, not input this module parses.
  evidence: Record<string, unknown>
}

export type OverallCheckStatus = 'pass' | 'warning' | 'fail'

export interface RunRevisionChecksResult {
  id: string
  revisionId: string
  checkDefinitionKey: string
  checkDefinitionVersion: number
  revisionIntegrityDigest: string
  checkDefinitionDigest: string
  inputDigest: string
  overallStatus: OverallCheckStatus
  passCount: number
  blockingFailureCount: number
  warningFailureCount: number
  infoFailureCount: number
  results: CheckItemResult[]
  runAt: string
  idempotent: boolean
}

export interface ReviewCheckResultWire {
  id: string
  workspace_id: string
  record_id: string
  revision_id: string
  check_definition_key: string
  check_definition_version: number
  revision_integrity_digest: string
  check_definition_digest: string
  input_digest: string
  overall_status: OverallCheckStatus
  pass_count: number
  blocking_failure_count: number
  warning_failure_count: number
  info_failure_count: number
  results: CheckItemResult[]
  run_by_user_id: string
  run_session_id: string
  run_role: string
  run_at: string
  idempotency_key: string
  created_at: string
}

export const reviewCheckQueryKeys = {
  resultsForRevision: (revisionId: string) =>
    ['review-checks', 'revision', revisionId] as const,
  result: (resultId: string) => ['review-checks', 'result', resultId] as const,
  resultsForRecord: (recordId: string) =>
    ['review-checks', 'record', recordId] as const,
}

export interface RunRevisionChecksInput {
  revisionId: string
  checkDefinitionKey: string
  checkDefinitionVersion: number
  idempotencyKey: string
}

export function runRevisionChecks(
  client: DataClient,
  input: RunRevisionChecksInput,
): Promise<RunRevisionChecksResult> {
  return client.rpc('run_revision_checks', {
    p_revision_id: input.revisionId,
    p_check_definition_key: input.checkDefinitionKey,
    p_check_definition_version: input.checkDefinitionVersion,
    p_confirmed: true,
    p_idempotency_key: input.idempotencyKey,
  })
}

export const DEFAULT_CHECK_DEFINITION_KEY = 'default-scientific-checks'
export const DEFAULT_CHECK_DEFINITION_VERSION = 2

export function runDefaultRevisionChecks(
  client: DataClient,
  revisionId: string,
): Promise<RunRevisionChecksResult> {
  return runRevisionChecks(client, {
    revisionId,
    checkDefinitionKey: DEFAULT_CHECK_DEFINITION_KEY,
    checkDefinitionVersion: DEFAULT_CHECK_DEFINITION_VERSION,
    idempotencyKey: `workspace-${revisionId}-${Date.now()}`,
  })
}

export function fetchReviewCheckResults(
  client: DataClient,
  revisionId: string,
): Promise<ReviewCheckResultWire[]> {
  return client.list<ReviewCheckResultWire>(
    'review_check_results',
    `?revision_id=eq.${revisionId}&order=run_at.desc`,
  )
}

export function fetchReviewCheckResult(
  client: DataClient,
  resultId: string,
): Promise<ReviewCheckResultWire | null> {
  return client
    .list<ReviewCheckResultWire>(
      'review_check_results',
      `?id=eq.${resultId}&limit=1`,
    )
    .then((rows) => (rows.length > 0 ? rows[0] : null))
}
