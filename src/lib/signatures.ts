import { t } from '#/copy'
import type { DataClient } from './data-client'
import { z } from 'zod'
import type { ReviewCheckResultWire } from './review-checks'
import type { ReviewSubmissionWire } from './reviews'
import type { SignaturePolicy } from './signature-certification'

export interface SignatureWire {
  id: string
  workspace_id: string
  submission_id: string
  revision_id: string
  record_id: string
  signature_meaning: SignatureMeaning
  assurance_level: SignatureAssuranceLevel
  revision_integrity_digest: string
  signer_user_id: string
  signer_session_id: string
  signer_role: string
  auth_method: SignatureAuthMethod
  confirmation_phrase: string
  signed_at: string
  created_at: string

  signer_name: string | null
}

export type PostSubmissionSignatureMeaning =
  'reviewed' | 'reviewed-and-approved' | 'witnessed'

export type SignatureMeaning =
  PostSubmissionSignatureMeaning | 'authored' | 'approve-for-record' | 'witness'

export type SignatureAssuranceLevel = 'standard'

export type SignatureAuthMethod =
  'session+name-confirmation' | 'password' | 'demo'

export interface SignRevisionResult {
  signatureId: string
  submissionId: string
  revisionId: string
  signatureMeaning: SignatureMeaning
  assuranceLevel: SignatureAssuranceLevel
  signedAt: string
}

export interface SignRevisionInput {
  submissionId: string
  signatureMeaning: PostSubmissionSignatureMeaning
  confirmationPhrase: string

  expectedRevisionDigest: string
  signingToken: string
}

export const SIGNATURE_MEANING_OPTIONS: {
  value: PostSubmissionSignatureMeaning
  label: string
  description: string
}[] = [
  {
    value: 'reviewed-and-approved',
    label: t('projects.signatures.reviewedAndApproved'),
    description: t('projects.signatures.iHaveReviewedThisRevision'),
  },
  {
    value: 'reviewed',
    label: t('projects.signatures.reviewed'),
    description: t('projects.signatures.iHaveReviewedThisRevision2'),
  },
  {
    value: 'witnessed',
    label: t('projects.signatures.witnessed'),
    description: t('projects.signatures.asARequestedWitnessI'),
  },
]

export const SIGNATURE_MEANING_LABEL: Record<SignatureMeaning, string> = {
  authored: t('projects.signatures.authored'),
  reviewed: t('projects.signatures.reviewed'),
  'reviewed-and-approved': t('projects.signatures.reviewedAndApproved'),
  witnessed: t('projects.signatures.witnessed'),
  'approve-for-record': t('projects.signatures.approveForRecord'),
  witness: t('projects.signatures.witness'),
}

export const ASSURANCE_LEVEL_LABEL: Record<SignatureAssuranceLevel, string> = {
  standard: t('projects.signatures.standard'),
}

export const ASSURANCE_LEVEL_STATEMENT: Record<
  SignatureAssuranceLevel,
  string
> = {
  standard: t('projects.signatures.yourIndependentlyVerifiedIdentityCurrent'),
}

export const signatureQueryKeys = {
  forSubmission: (submissionId: string) =>
    ['sign-001', 'signatures', 'submission', submissionId] as const,
  forRevision: (revisionId: string) =>
    ['sign-001', 'signatures', 'revision', revisionId] as const,
  forRecord: (recordId: string) => ['signatures', 'record', recordId] as const,
  eligibility: (submissionId: string, userId: string) =>
    ['signatures', 'eligibility', submissionId, userId] as const,
}

export function fetchSignaturesForSubmission(
  client: DataClient,
  submissionId: string,
): Promise<SignatureWire[]> {
  return client.list<SignatureWire>(
    'signatures',
    `?submission_id=eq.${submissionId}&order=signed_at.asc`,
  )
}

export function fetchSignaturesForRecord(
  client: DataClient,
  recordId: string,
): Promise<SignatureWire[]> {
  return client.list<SignatureWire>(
    'signatures',
    `?record_id=eq.${recordId}&order=signed_at.asc,id.asc`,
  )
}

export interface SignatureWitnessRequestWire {
  id: string
  submission_id: string
  witness_user_id: string
  revision_digest: string
  due_at: string | null
}

export interface SignatureWitnessCandidate {
  user_id: string
  name: string
  workspace_role: string | null

  can_read_record: boolean
}

export async function fetchSignatureWitnessCandidates(
  client: DataClient,
  submissionId: string,
): Promise<SignatureWitnessCandidate[]> {
  return z
    .array(
      z.object({
        user_id: z.string(),
        name: z.string(),
        workspace_role: z.string().nullable(),
        can_read_record: z.boolean(),
      }),
    )
    .parse(
      await client.rpc('signature_witness_candidates', {
        p_submission_id: submissionId,
      }),
    )
}

export interface SignatureEligibility {
  writer: boolean
  requests: SignatureWitnessRequestWire[]
}

export function signatureChecksPassed(
  results: ReviewCheckResultWire[],
  integrityDigest: string | null,
): boolean {
  if (!integrityDigest) return false

  if (results.length === 0) return false

  const latest = [...results].sort(
    (a, b) => Date.parse(b.run_at) - Date.parse(a.run_at),
  )[0]

  return (
    latest.revision_integrity_digest === integrityDigest &&
    latest.blocking_failure_count === 0 &&
    latest.overall_status !== 'fail'
  )
}

export async function fetchSignatureEligibility(
  client: DataClient,
  submission: ReviewSubmissionWire,
  userId: string,
): Promise<SignatureEligibility> {
  const [writer, requests] = await Promise.all([
    client.rpc('is_workspace_writer', {
      p_workspace_id: submission.workspace_id,
    }),
    client.list<SignatureWitnessRequestWire>(
      'signature_witness_requests',
      `?submission_id=eq.${submission.id}&witness_user_id=eq.${encodeURIComponent(userId)}`,
    ),
  ])

  return { writer: z.boolean().parse(writer), requests }
}

const POLICY_MEANING: Record<PostSubmissionSignatureMeaning, string> = {
  reviewed: 'Reviewed',
  'reviewed-and-approved': 'Approved',
  witnessed: 'Witnessed',
}

export function signatureMeaningEnabled(
  policy: SignaturePolicy | undefined,
  meaning: PostSubmissionSignatureMeaning,
): boolean {
  return policy?.meanings[POLICY_MEANING[meaning]] !== false
}

export function availableSignatureMeanings(input: {
  policy?: SignaturePolicy
  submission: ReviewSubmissionWire | null
  currentUserId: string
  integrityDigest: string | null
  supersededByRevisionId: string | null
  certificationCurrent: boolean

  checksPassed: boolean
  eligibility: SignatureEligibility | undefined
  signatures: SignatureWire[]

  authorMaySign?: boolean
}): PostSubmissionSignatureMeaning[] {
  const { submission, currentUserId, integrityDigest, eligibility } = input

  if (
    !submission ||
    !input.certificationCurrent ||
    !input.checksPassed ||
    !eligibility?.writer ||
    !integrityDigest ||
    input.supersededByRevisionId !== null ||
    (currentUserId === submission.submitted_by_user_id &&
      !input.authorMaySign) ||
    !['submitted', 'approved'].includes(submission.state)
  )
    return []

  const available = (option: (typeof SIGNATURE_MEANING_OPTIONS)[number]) => {
    if (!signatureMeaningEnabled(input.policy, option.value)) return false

    if (
      input.signatures.some(
        (signature) =>
          signature.signer_user_id === currentUserId &&
          signature.signature_meaning === option.value,
      )
    )
      return false

    if (
      option.value === 'reviewed' &&
      input.signatures.some(
        (signature) =>
          signature.signer_user_id === currentUserId &&
          signature.signature_meaning === 'reviewed-and-approved',
      )
    )
      return false

    if (option.value === 'witnessed')
      return eligibility.requests.some(
        (request) =>
          request.witness_user_id === currentUserId &&
          request.revision_digest === integrityDigest,
      )

    return (
      submission.assigned_reviewer_user_ids.includes(currentUserId) &&
      (option.value === 'reviewed' || submission.state === 'approved')
    )
  }

  return SIGNATURE_MEANING_OPTIONS.flatMap((option) =>
    available(option) ? [option.value] : [],
  )
}

export function requestSignatureWitness(
  client: DataClient,
  input: {
    submissionId: string
    witnessUserId: string
    expectedRevisionDigest: string
    dueAt: string | null
  },
): Promise<{
  id: string
  submissionId: string
  revisionId: string
  witnessUserId: string
}> {
  return client.rpc('request_signature_witness', {
    p_submission_id: input.submissionId,
    p_witness_user_id: input.witnessUserId,
    p_expected_revision_digest: input.expectedRevisionDigest,
    p_due_at: input.dueAt,
  })
}

export function signRevision(
  client: DataClient,
  input: SignRevisionInput,
): Promise<SignRevisionResult> {
  return client.rpc('sign_revision', {
    p_submission_id: input.submissionId,
    p_signature_meaning: input.signatureMeaning,
    p_confirmation_phrase: input.confirmationPhrase,
    p_expected_revision_digest: input.expectedRevisionDigest,
    p_signing_token: input.signingToken,
  })
}

export type SignatureStepUpInput = { workspaceId: string; password: string } & (
  | {
      purpose: 'sign'
      submissionId: string
      revisionDigest: string
      signatureMeaning: PostSubmissionSignatureMeaning
    }
  | {
      purpose: 'sign-part'
      partId: string
      revisionDigest: string
      signatureMeaning: 'signed' | 'witnessed'
    }
  | {
      purpose: 'author-submit'
      recordId: string
      revisionDigest: string
      workflowDefinitionKey: string
      workflowDefinitionVersion: number
      reviewerUserIds: string[]
      confirmed: boolean
      idempotencyKey: string
      dueAt: string | null
    }
  | { purpose: 'certify' | 'practice' }
)

export async function requestSignatureStepUp(input: SignatureStepUpInput) {
  return z
    .object({
      token: z.string(),
      expiresAt: z.string(),
      authMethod: z.enum(['password', 'demo']),
    })
    .parse(await postSignatureAuthentication(input))
}

export type SignatureCredentialInput = { workspaceId: string } & (
  | { purpose: 'enroll-request' | 'recover-request' }
  | { purpose: 'enroll' | 'recover'; password: string; secret: string }
)

export async function requestSignatureCredential(
  input: SignatureCredentialInput,
): Promise<void> {
  await postSignatureAuthentication(input)
}

export class SignatureStepUpError extends Error {
  readonly status: number
  readonly code: string | undefined
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'SignatureStepUpError'
    this.status = status
    this.code = code
  }
}

export function isExpiredSigningSession(
  error: unknown,
): error is SignatureStepUpError {
  return (
    error instanceof SignatureStepUpError && error.code === 'session_expired'
  )
}

export interface ExpiredSigningSignInSearch {
  state: 'expired-signing'
  next: string
}

export function expiredSigningSignInSearch(
  pathname: string,
): ExpiredSigningSignInSearch {
  return {
    state: 'expired-signing',
    next: pathname.startsWith('/') ? pathname : '/',
  }
}

async function postSignatureAuthentication(
  input: SignatureStepUpInput | SignatureCredentialInput,
): Promise<z.core.util.JSONType> {
  const response = await fetch('/api/signatures/step-up', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  })

  if (!response.ok) {
    const error = z
      .object({ message: z.string(), code: z.string().optional() })
      .safeParse(z.json().parse(await response.json()))

    throw new SignatureStepUpError(
      response.status,
      error.success
        ? error.data.message
        : t('projects.signatures.signingAuthenticationFailed'),
      error.success ? error.data.code : undefined,
    )
  }

  return z.json().parse(await response.json())
}
