import type { NotebookBlock, NotebookRecord } from '#/lib/notebook-data'
import { isCanonicalSheetBlock, sheetBlockInstanceId } from '#/lib/sheet-block'

export type SubmissionCheckState =
  'pass' | 'fail' | 'warn' | 'pending' | 'manual'

export interface SubmissionCheck {
  id: string
  label: string
  state: SubmissionCheckState
  detail: string
}

export interface SubmissionReadinessInput {
  hasUnsavedWork: boolean
  archivedAt: string | null
  lockedAt: string | null

  activeReview: boolean

  reviewerCount: number

  minReviewers?: number

  /** Reviewers other than the author, when the lab or project asks for an independent reviewer. */
  independentReviewerCount?: number

  /** In a regulated lab with only the author chosen as reviewer: someone else has to sign. */
  signerMustBeSomeoneElse?: boolean

  digest: string | null
  digestPending: boolean
  digestError: string | null

  sheetCount?: number

  sheetsSaving?: boolean

  openItems?: Array<{
    id: string
    label: string
    detail: string
    blocking: boolean
  }>
}

function reviewersState(
  input: SubmissionReadinessInput,
  minReviewers: number,
): SubmissionCheckState {
  if (
    input.reviewerCount < minReviewers ||
    (input.independentReviewerCount ?? 1) < 1
  )
    return 'fail'

  return input.signerMustBeSomeoneElse ? 'warn' : 'pass'
}

export function submissionReadinessChecks(
  input: SubmissionReadinessInput,
): SubmissionCheck[] {
  const submittableState =
    !input.archivedAt && !input.lockedAt && !input.activeReview

  const minReviewers = Math.max(1, input.minReviewers ?? 1)

  const checks: SubmissionCheck[] = [
    {
      id: 'unsaved-drafts',
      label: 'Everything is saved',
      state: input.hasUnsavedWork ? 'fail' : 'pass',
      detail: input.hasUnsavedWork
        ? 'Some blocks have changes that are not saved yet. Save or discard them before you submit.'
        : 'Every change is saved.',
    },
    {
      id: 'notebook-state',
      label: 'Notebook can be submitted',
      state: submittableState ? 'pass' : 'fail',
      detail: submittableState
        ? 'This notebook is open for submitting.'
        : 'A notebook that is archived, locked or already in review can’t be submitted.',
    },
    {
      id: 'snapshot-digest',
      label: 'Notebook checked',
      state: input.digest ? 'pass' : input.digestError ? 'fail' : 'pending',
      detail: input.digest
        ? 'The content that will be sent for review has been checked.'
        : input.digestPending
          ? 'Checking your notebook…'
          : (input.digestError ?? 'Checking your notebook…'),
    },
    {
      id: 'reviewers',
      label:
        minReviewers === 1
          ? 'A reviewer is chosen'
          : `At least ${minReviewers} reviewers are chosen`,
      state: reviewersState(input, minReviewers),
      detail:
        input.reviewerCount >= minReviewers &&
        (input.independentReviewerCount ?? 1) < 1
          ? 'This project needs a reviewer other than you. Choose someone else.'
          : input.signerMustBeSomeoneElse
            ? 'In a regulated lab someone other than you has to sign this. Choose another reviewer in the list above, or it can’t be finished.'
            : input.reviewerCount >= minReviewers
              ? 'Reviewers will be asked as soon as you submit.'
              : minReviewers === 1
                ? 'Choose someone to review this notebook.'
                : `Your workspace asks for at least ${minReviewers} reviewers on every submission.`,
    },
  ]

  for (const item of input.openItems ?? [])
    checks.push({
      id: `open:${item.id}`,
      label: item.label,
      state: item.blocking ? 'fail' : 'warn',
      detail: item.detail,
    })

  if ((input.sheetCount ?? 0) > 0)
    checks.push({
      id: 'sheet-edits',
      label: 'Sheets are saved',
      state: input.sheetsSaving ? 'pending' : 'pass',
      detail: input.sheetsSaving
        ? 'Saving your latest sheet edits. The snapshot is taken once they land.'
        : 'Every sheet edit is saved.',
    })

  return checks
}

export function submissionHasBlockingChecks(
  checks: SubmissionCheck[],
): boolean {
  return checks.some((check) => check.state === 'fail')
}

export function submissionSheetInstanceIds(blocks: NotebookBlock[]): string[] {
  const ids: string[] = []
  const seen = new Set<string>()

  for (const block of blocks) {
    if (block.type !== 'sheet' && block.type !== 'sheet_shared') continue

    if (!isCanonicalSheetBlock(block.payload)) continue
    const id = sheetBlockInstanceId(block.payload)

    if (id && !seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  }

  return ids
}

export interface SubmissionCompositionSummary {
  blockCount: number
  sheetCount: number
}

export function submissionCompositionSummary(
  blocks: NotebookBlock[],
): SubmissionCompositionSummary {
  return {
    blockCount: blocks.length,
    sheetCount: submissionSheetInstanceIds(blocks).length,
  }
}

export function stableStringify<Value>(value: Value): string {
  if (value === null || !(value instanceof Object)) return JSON.stringify(value)

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`
  }

  const entries = Object.entries(value).filter(([, v]) => v !== undefined)

  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`)
    .join(',')}}`
}

function fnv1a(input: string): string {
  let hash = 0x811c9dc5

  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }

  return (hash >>> 0).toString(16)
}

export interface SubmissionCanonicalInput {
  record: NotebookRecord | null

  blocks: NotebookBlock[]
}

export function submissionCanonicalSignature(
  input: SubmissionCanonicalInput,
): string {
  const { record, blocks } = input

  const blockPart = [...blocks]
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
    .map(
      (block) =>
        `${block.id}:${block.type}:${block.order}:${block.version}:${block.payloadSchemaVersion}:${fnv1a(stableStringify(block.payload))}`,
    )
    .join(',')

  const recordPart = record
    ? [
        record.id,
        record.title,
        record.status,
        String(record.structureVersion),
        String(record.metadataVersion),
        record.updatedAt,
        String(record.lockedAt),
        String(record.archivedAt),
        stableStringify(record.tags),
        stableStringify(record.properties),
      ].join('|')
    : 'no-record'

  return `${recordPart}#${blockPart}`
}
