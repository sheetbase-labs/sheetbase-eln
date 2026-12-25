import { unknownPersonLabel } from '#/lib/unknown-person'
import { z } from 'zod'

import { formatRelativeTime } from '#/lib/notebook-data'
import type { StoredJson } from '#/lib/sheet-presentation-view'
import type { TimelineEventWire } from '#/lib/sign-002'
import { t } from '#/copy'
import { AUDIT_DECISION_ICONS, AUDIT_OPERATION_ICONS } from './audit-icons'
import type { AuditEvent } from './audit-trail'
import { changeEventPhrase } from './history-phrases'
import { entityLabel } from '#/lib/audit-history'

const changeValueSchema = z
  .union([z.string(), z.number(), z.boolean()])
  .nullish()
  .catch(undefined)

const capturedChangesSchema = z.object({
  changes: z.record(
    z.string(),
    z.object({
      label: z.string(),
      from: changeValueSchema,
      to: changeValueSchema,
    }),
  ),
})

const MAX_CHANGES_NAMED = 2
const MAX_VALUE_LENGTH = 24

function changeValue(value: string | number | boolean | null | undefined) {
  return value === null || value === undefined ? '' : String(value)
}

/** "Volume 15 to 14.2" where the entry holds both values, else just the label. */
function changePhrase(change: {
  label: string
  from?: string | number | boolean | null
  to?: string | number | boolean | null
}): string {
  const from = changeValue(change.from)
  const to = changeValue(change.to)

  if (from.length > MAX_VALUE_LENGTH || to.length > MAX_VALUE_LENGTH)
    return change.label

  if (from && to) return `${change.label} ${from} to ${to}`

  if (to) return `${change.label} ${to}`

  return change.label
}

const primitiveSchema = z.union([z.string(), z.number(), z.boolean()])

function wireText(value: StoredJson | undefined): string {
  const primitive = primitiveSchema.safeParse(value).data

  return primitive === undefined ? '' : String(primitive)
}

function actorLabel(
  actorUserId: string | null | undefined,
  currentUserId?: string,
  currentUserName?: string,
  nameOf?: (userId: string) => string | undefined,
): string {
  if (!actorUserId) return t('projects.recordHistory.system')

  if (currentUserId && actorUserId === currentUserId && currentUserName) {
    return currentUserName
  }

  return nameOf?.(actorUserId) ?? unknownPersonLabel(actorUserId)
}

const PAST_TENSE = new Map<string, string>([
  ['create', 'created'],
  ['update', 'updated'],
  ['delete', 'deleted'],
  ['archive', 'archived'],
  ['restore', 'restored'],
  ['move', 'moved'],
  ['link', 'linked'],
  ['unlink', 'unlinked'],
  ['lock', 'locked'],
  ['amend', 'amended'],
  ['quarantine', 'quarantined'],
  ['resolve', 'resolved'],
  ['reopen', 'reopened'],
  ['suspend', 'suspended'],
  ['revoke', 'revoked'],
])

function words(value: string): string {
  return value.replace(/[_-]+/g, ' ').trim()
}

function sentence(value: string): string {
  const text = words(value)

  return text.charAt(0).toUpperCase() + text.slice(1)
}

const DECISION_TITLES = new Map([
  ['approve', 'Approved'],
  ['request_changes', 'Asked for changes'],
  ['reject', 'Rejected'],
])

function friendlyTitle(event: TimelineEventWire): string {
  if (event.type === 'submission') return 'Submitted for review'

  if (event.type === 'decision')
    return (
      DECISION_TITLES.get(wireText(event.decision)) ?? sentence(event.title)
    )

  if (event.type === 'change_event') {
    const phrase = changeEventPhrase(event)

    if (phrase) return phrase

    const entity =
      z.string().safeParse(event.eventType).data ?? event.title.split(' ')[0]

    const operation = wireText(event.operation)
    const done = PAST_TENSE.get(operation) ?? words(operation)

    const label = entityLabel(entity).toLowerCase()
    const article = /^[aeiou]/.test(label) ? 'an' : 'a'

    return (
      sentence(`${done} ${article} ${label}`.trim()) || sentence(event.title)
    )
  }

  return sentence(event.title)
}

function pickIcon(event: TimelineEventWire) {
  switch (event.type) {
    case 'signature':
      return 'edit'
    case 'comment':
      return 'comment'
    case 'check':
      return 'listChecks'
    case 'submission':
      return 'clipboardList'
    case 'decision':
      return AUDIT_DECISION_ICONS[wireText(event.decision)] ?? 'history'
    case 'revision':
      return 'gitCommit'
    case 'change_event':
      return AUDIT_OPERATION_ICONS[wireText(event.operation)] ?? 'history'
    default:
      return 'history'
  }
}

function detailPhrase(event: TimelineEventWire): string {
  switch (event.type) {
    case 'change_event': {
      const captured = capturedChangesSchema.safeParse(event.payload).data
        ?.changes

      const all = Object.values(captured ?? {})

      if (all.length === 0) return ''

      const named = all.slice(0, MAX_CHANGES_NAMED).map(changePhrase)
      const more = all.length - named.length

      return more > 0 ? `${named.join(', ')} +${more}` : named.join(', ')
    }

    case 'revision': {
      const reason = wireText(event.reason)

      return reason === 'submit' ? '' : reason
    }

    case 'submission':
      return ''
    case 'decision':
      return DECISION_TITLES.has(wireText(event.decision))
        ? ''
        : words(wireText(event.decision))
    case 'check': {
      const status = wireText(event.overallStatus)

      return status === 'pass'
        ? 'passed'
        : status === 'fail'
          ? 'failed'
          : status
    }

    case 'signature':
      return wireText(event.signatureMeaning)
    case 'comment':
      return wireText(event.state)
    default:
      return ''
  }
}

function withoutGenericCreate(
  events: TimelineEventWire[],
): TimelineEventWire[] {
  const isCreate = (event: TimelineEventWire, generic: boolean) =>
    event.type === 'change_event' &&
    event.operation === 'create' &&
    (event.eventType === 'record') === generic

  if (!events.some((event) => isCreate(event, false))) return events

  return events.filter((event) => !isCreate(event, true))
}

export function mapTimelineEvents(
  events: TimelineEventWire[],
  currentUserId?: string,
  currentUserName?: string,
  nameOf?: (userId: string) => string | undefined,
): AuditEvent[] {
  return withoutGenericCreate(events).map((event) => ({
    id: `${event.type}-${event.id}`,
    type: event.type,
    title: friendlyTitle(event),
    actor: {
      name: actorLabel(
        event.actorUserId,
        currentUserId,
        currentUserName,
        nameOf,
      ),
      userId: event.actorUserId,
    },
    timestamp: formatRelativeTime(event.ts),
    icon: pickIcon(event),
    target: detailPhrase(event) || undefined,
  }))
}
