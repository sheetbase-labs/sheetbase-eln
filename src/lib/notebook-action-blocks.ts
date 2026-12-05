import { z } from 'zod'

import type { SignatureMeaning, SignatureWire } from './signatures'
import { notebookOutline } from './notebook-outline'
import type { NotebookBlock } from './notebook-data'

const signatureMeaningSchema = z.enum([
  'reviewed',
  'reviewed-and-approved',
  'witnessed',
])

export const SIGNATURE_REQUEST_MEANINGS: readonly SignatureMeaning[] =
  signatureMeaningSchema.options

export interface SignatureRequestPayload {
  requestedUserId: string | null

  requestedUserName: string | null
  meaning: SignatureMeaning
  note: string
}

export const EMPTY_SIGNATURE_REQUEST_PAYLOAD: SignatureRequestPayload = {
  requestedUserId: null,
  requestedUserName: null,
  meaning: 'reviewed',
  note: '',
}

const correctiveActionStatusSchema = z.enum([
  'open',
  'in-progress',
  'done',
  'void',
])

export const CORRECTIVE_ACTION_STATUSES: readonly CorrectiveActionStatus[] =
  correctiveActionStatusSchema.options

export type CorrectiveActionStatus = z.infer<
  typeof correctiveActionStatusSchema
>

export const CORRECTIVE_ACTION_STATUS_LABEL: Record<
  CorrectiveActionStatus,
  string
> = {
  open: 'Open',
  'in-progress': 'In progress',
  done: 'Done',
  void: 'Void',
}

export interface CorrectiveActionItem {
  id: string
  action: string

  ownerUserId: string | null
  ownerName: string | null

  due: string | null
  status: CorrectiveActionStatus
}

export interface CorrectiveActionsPayload {
  items: CorrectiveActionItem[]
}

export const EMPTY_CORRECTIVE_ACTIONS_PAYLOAD: CorrectiveActionsPayload = {
  items: [],
}

export interface ActionBlockFieldError {
  code:
    'invalid_payload_shape' | 'missing_required_field' | 'invalid_field_value'
  field?: string
  message: string
}

const payloadFields = z.record(z.string(), z.unknown())

const textValue = z.string()

export function validateSignatureRequest(
  payload: z.input<z.ZodUnknown>,
): ActionBlockFieldError[] {
  const fields = payloadFields.safeParse(payload)

  if (!fields.success)
    return [
      { code: 'invalid_payload_shape', message: 'payload must be an object' },
    ]

  const decoded = fields.data
  const errors: ActionBlockFieldError[] = []

  for (const key of ['requestedUserId', 'requestedUserName'] as const) {
    const value = decoded[key]

    if (value === null || value === undefined) continue

    if (!textValue.safeParse(value).success) {
      errors.push({
        code: 'invalid_field_value',
        field: key,
        message: `${key} must be a string or null`,
      })
    }
  }

  if (
    decoded.meaning !== undefined &&
    !signatureMeaningSchema.safeParse(decoded.meaning).success
  ) {
    errors.push({
      code: 'invalid_field_value',
      field: 'meaning',
      message: `meaning must be one of ${SIGNATURE_REQUEST_MEANINGS.join(', ')}`,
    })
  }

  if (
    decoded.note !== undefined &&
    !textValue.safeParse(decoded.note).success
  ) {
    errors.push({
      code: 'invalid_field_value',
      field: 'note',
      message: 'note must be a string',
    })
  }

  return errors
}

export function validateCorrectiveActions(
  payload: z.input<z.ZodUnknown>,
): ActionBlockFieldError[] {
  const fields = payloadFields.safeParse(payload)

  if (!fields.success)
    return [
      { code: 'invalid_payload_shape', message: 'payload must be an object' },
    ]

  const items = z.array(z.unknown()).safeParse(fields.data.items)

  if (!items.success) {
    return [
      {
        code: 'missing_required_field',
        field: 'items',
        message: 'items is required and must be an array',
      },
    ]
  }

  const errors: ActionBlockFieldError[] = []

  items.data.forEach((item, i) => {
    const entry = payloadFields.safeParse(item)

    if (!entry.success) {
      errors.push({
        code: 'invalid_field_value',
        field: `items[${i}]`,
        message: 'each action must be an object',
      })

      return
    }

    if (!textValue.safeParse(entry.data.action).success) {
      errors.push({
        code: 'missing_required_field',
        field: `items[${i}].action`,
        message: 'action is required',
      })
    }

    for (const key of ['ownerUserId', 'ownerName', 'due'] as const) {
      const value = entry.data[key]

      if (value === null || value === undefined) continue

      if (!textValue.safeParse(value).success) {
        errors.push({
          code: 'invalid_field_value',
          field: `items[${i}].${key}`,
          message: `${key} must be a string or null`,
        })
      }
    }

    if (
      entry.data.status !== undefined &&
      !correctiveActionStatusSchema.safeParse(entry.data.status).success
    ) {
      errors.push({
        code: 'invalid_field_value',
        field: `items[${i}].status`,
        message: `status must be one of ${CORRECTIVE_ACTION_STATUSES.join(', ')}`,
      })
    }
  })

  return errors
}

export function isSignatureRequestPayload(
  payload: z.input<z.ZodUnknown>,
): payload is SignatureRequestPayload {
  return validateSignatureRequest(payload).length === 0
}

export function isCorrectiveActionsPayload(
  payload: z.input<z.ZodUnknown>,
): payload is CorrectiveActionsPayload {
  return validateCorrectiveActions(payload).length === 0
}

export interface ActionBlockContext {
  revisionId: string | null

  supersededByRevisionId?: string | null

  signatures?: readonly SignatureWire[]
}

export type SignatureRequestState =
  'unassigned' | 'awaiting' | 'requested' | 'signed' | 'changed' | 'superseded'

function signatureMatchesRequest(
  signature: SignatureWire,
  payload: SignatureRequestPayload,
): boolean {
  if (signature.signature_meaning !== payload.meaning) return false

  if (payload.requestedUserId)
    return signature.signer_user_id === payload.requestedUserId

  if (!payload.requestedUserName) return false

  return (
    (signature.signer_name ?? '').trim().toLowerCase() ===
    payload.requestedUserName.trim().toLowerCase()
  )
}

export function signatureRequestState(
  payload: SignatureRequestPayload,
  context: ActionBlockContext = { revisionId: null },
): SignatureRequestState {
  if (!payload.requestedUserId && !payload.requestedUserName)
    return 'unassigned'

  if (context.supersededByRevisionId) return 'superseded'

  const match = (context.signatures ?? []).find((signature) =>
    signatureMatchesRequest(signature, payload),
  )

  if (match) {
    if (context.revisionId && match.revision_id !== context.revisionId)
      return 'changed'

    return 'signed'
  }

  return context.revisionId ? 'requested' : 'awaiting'
}

export const SIGNATURE_REQUEST_STATE_LABEL: Record<
  SignatureRequestState,
  string
> = {
  unassigned: 'No signer chosen',
  awaiting: 'Requested for the next submission',
  requested: 'Not signed yet',
  signed: 'Signed',
  changed: 'Signed revision has changed',
  superseded: 'Revision amended — request again',
}

export function signatureRequestExplanation(
  state: SignatureRequestState,
  context: ActionBlockContext = { revisionId: null },
): string | null {
  switch (state) {
    case 'unassigned':
      return 'Choose who should sign and the meaning before submitting.'
    case 'awaiting':
      return 'The request is raised when this notebook is submitted.'
    case 'changed':
      return 'A signature exists, but against a revision that is no longer current. Request it again.'
    case 'superseded':
      return context.supersededByRevisionId
        ? `This revision has been superseded by ${context.supersededByRevisionId.slice(0, 8)}. The request must be made again on the amended revision.`
        : 'This revision has been superseded. Request again on the amended revision.'
    default:
      return null
  }
}

export interface CorrectiveActionOwner {
  label: string
  missing: boolean
}

export function correctiveActionOwner(
  item: CorrectiveActionItem,
): CorrectiveActionOwner {
  const name = item.ownerName?.trim()

  if (!name) return { label: 'No owner', missing: true }

  return { label: name, missing: false }
}

export interface CorrectiveActionsSummary {
  open: number
  inProgress: number
  done: number
  void: number
  unowned: number
}

export function correctiveActionsSummary(
  payload: CorrectiveActionsPayload,
): CorrectiveActionsSummary {
  const summary: CorrectiveActionsSummary = {
    open: 0,
    inProgress: 0,
    done: 0,
    void: 0,
    unowned: 0,
  }

  for (const item of payload.items) {
    if (item.status === 'open') summary.open += 1
    else if (item.status === 'in-progress') summary.inProgress += 1
    else if (item.status === 'done') summary.done += 1
    else summary.void += 1

    if (correctiveActionOwner(item).missing) summary.unowned += 1
  }

  return summary
}

export interface RequiredSectionEntry {
  label: string
  state: 'present' | 'missing'
}

export function requiredSectionChecklist(
  blocks: ReadonlyArray<NotebookBlock>,
  requiredLabels: readonly string[],
): RequiredSectionEntry[] {
  if (requiredLabels.length === 0) return []
  const present = new Set<string>()

  for (const entry of notebookOutline(blocks)) {
    present.add(entry.text.trim().toLowerCase())
  }

  for (const block of blocks) {
    const title = textValue.safeParse(block.payload.title)

    if (title.success) present.add(title.data.trim().toLowerCase())
  }

  return requiredLabels.map((label) => ({
    label,
    state: present.has(label.trim().toLowerCase()) ? 'present' : 'missing',
  }))
}

export interface RequestedSignatureRow {
  blockId: string
  signerLabel: string
  meaning: SignatureMeaning
  state: SignatureRequestState
  statusLabel: string
}

export function requestedSignatureRows(
  blocks: ReadonlyArray<NotebookBlock>,
  context: ActionBlockContext = { revisionId: null },
): RequestedSignatureRow[] {
  const rows: RequestedSignatureRow[] = []

  for (const block of blocks) {
    if (block.type !== 'signature_request') continue

    if (!isSignatureRequestPayload(block.payload)) continue
    const payload = block.payload
    const state = signatureRequestState(payload, context)
    rows.push({
      blockId: block.id,
      signerLabel: payload.requestedUserName?.trim() || 'No signer chosen',
      meaning: payload.meaning,
      state,
      statusLabel: SIGNATURE_REQUEST_STATE_LABEL[state],
    })
  }

  return rows
}
