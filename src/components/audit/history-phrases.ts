import { z } from 'zod'

import { BLOCK_TYPE_LABELS } from '#/lib/audit-history'
import type { TimelineEventWire } from '#/lib/sign-002'

const word = z.string().optional().catch(undefined)
const amount = z.coerce.number().optional().catch(undefined)

const payloadSchema = z
  .object({
    operation: word,
    type: word,
    targetIdentifier: word,
    toLocation: word,
    quantityUnit: word,
    quantityDelta: amount,
  })
  .catch({})

type Payload = z.infer<typeof payloadSchema>

/** What happened to the record itself. The page says which record, so the verb is enough. */
const RECORD_VERBS = new Map([
  ['create', 'Created'],
  ['update', 'Updated'],
  ['archive', 'Archived'],
  ['restore', 'Restored'],
  ['move', 'Moved'],
  ['lock', 'Locked'],
  ['amend', 'Amended'],
  ['delete', 'Deleted'],
])

function withAmount(verb: string, payload: Payload): string {
  const delta = payload.quantityDelta

  if (!delta) return verb

  const size = Math.abs(delta).toLocaleString('en-GB', {
    maximumFractionDigits: 2,
  })

  return [verb, size, payload.quantityUnit].filter(Boolean).join(' ')
}

function samplePhrase(payload: Payload): string | null {
  switch (payload.operation) {
    case 'create':
      return 'Registered'
    case 'receive':
      return withAmount('Received', payload)
    case 'consume':
      return withAmount('Withdrew', payload)
    case 'transfer':
      return payload.toLocation ? `Moved to ${payload.toLocation}` : 'Moved'
    case 'edit':
      return 'Edited'
    case 'archive':
      return 'Archived'
    case 'restore':
      return 'Restored'
    case 'print':
      return 'Printed a label'
    default:
      return null
  }
}

function blockPhrase(operation: string, payload: Payload): string | null {
  const type = payload.type ?? ''
  const labels = new Map(Object.entries(BLOCK_TYPE_LABELS))
  const what = (labels.get(type) ?? 'notebook block').toLowerCase()

  if (operation === 'create') return `Added ${what}`

  if (operation === 'update') return `Edited ${what}`

  if (operation === 'delete') return `Removed ${what}`

  return null
}

/** A plain line for a change, or null where the generic "verb a thing" is right. */
export function changeEventPhrase(event: TimelineEventWire): string | null {
  const entity =
    z.string().safeParse(event.eventType).data ?? event.title.split(' ')[0]

  const operation = z.string().catch('').parse(event.operation)
  const payload = payloadSchema.parse(event.payload ?? {})

  switch (entity) {
    case 'record':
      return RECORD_VERBS.get(operation) ?? null
    case 'sample_event':
      return samplePhrase(payload)
    case 'block':
      return blockPhrase(operation, payload)
    case 'record_link':
      return `${operation === 'delete' || operation === 'unlink' ? 'Unlinked' : 'Linked'} ${payload.targetIdentifier ?? 'a record'}`
    default:
      return null
  }
}

/** Two entries for one save: a sample's own event and the row it changed. */
const RECORD_TWIN = new Map([
  ['edit', 'update'],
  ['transfer', 'update'],
  ['consume', 'update'],
  ['receive', 'update'],
  ['create', 'create'],
  ['archive', 'archive'],
  ['restore', 'restore'],
])

/**
 * The short activity list says each thing once. The full history keeps every
 * entry of the trail.
 */
export function withoutTwins(
  events: readonly TimelineEventWire[],
): TimelineEventWire[] {
  const said = new Set(
    events.flatMap((event) => {
      if (event.eventType !== 'sample_event') return []
      const { operation = '' } = payloadSchema.parse(event.payload ?? {})
      const twin = RECORD_TWIN.get(operation)

      return twin ? [`${event.ts} ${twin}`] : []
    }),
  )

  const hasReview = events.some(
    (event) => event.type === 'submission' || event.type === 'decision',
  )

  return events.filter((event) => {
    if (event.type === 'revision')
      return !hasReview || event.reason !== 'submit'

    if (event.type !== 'change_event') return true

    if (event.eventType === 'record')
      return !said.has(
        `${event.ts} ${z.string().catch('').parse(event.operation)}`,
      )

    return !(
      hasReview &&
      (event.eventType === 'review_submission' ||
        event.eventType === 'review_decision')
    )
  })
}
