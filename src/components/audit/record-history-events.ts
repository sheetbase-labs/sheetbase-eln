import { unknownPersonLabel } from '#/lib/unknown-person'
import { z } from 'zod'

import { formatRelativeTime } from '#/lib/notebook-data'
import type { StoredJson } from '#/lib/sheet-presentation-view'
import type { TimelineEventWire } from '#/lib/sign-002'
import { t } from '#/copy'
import { AUDIT_DECISION_ICONS, AUDIT_OPERATION_ICONS } from './audit-icons'
import type { AuditEvent } from './audit-trail'
import { entityLabel } from '#/lib/audit-history'

const capturedChangesSchema = z.object({
  changes: z.record(z.string(), z.object({ label: z.string() })),
})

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

function friendlyTitle(event: TimelineEventWire): string {
  if (event.type === 'change_event') {
    const entity =
      z.string().safeParse(event.eventType).data ?? event.title.split(' ')[0]

    const operation = wireText(event.operation)
    const done = PAST_TENSE.get(operation) ?? words(operation)

    if (entity === 'record_link')
      return sentence(
        operation === 'delete' || operation === 'unlink'
          ? 'unlinked a record'
          : 'linked a record',
      )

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

      const labels = Object.values(captured ?? {}).map((change) => change.label)

      if (labels.length > 0) return labels.join(', ')

      return ''
    }

    case 'revision': {
      const reason = wireText(event.reason)

      return reason === 'submit' ? '' : reason
    }

    case 'submission':
      return ''
    case 'decision':
      return words(wireText(event.decision))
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
