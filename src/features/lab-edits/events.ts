import type { EventCatalogueEntry } from '#/lib/event-catalogue'

const everywhere = Object.freeze({ webhook: true, sse: true, pipeline: true })

export const LAB_EDITS_EVENTS: readonly EventCatalogueEntry[] = Object.freeze([
  {
    name: 'resource.updated',
    family: 'booking',
    summary:
      'Something that can be booked, other than an instrument, was renamed, moved, resized or archived.',
    producer: {
      entityType: 'calendar_resource',
      operation: 'update',
      when: { key: 'resource_type', notEquals: 'instrument' },
    },
    wireName: 'resource.updated',
    status: 'stable',
    introducedIn: 'lab-edits-01',
    consumers: everywhere,
    notes:
      'Payload is the resource row. An archived item has `status` inactive.',
  },
  {
    name: 'recurring.updated',
    family: 'booking',
    summary: 'A repeating booking or experiment was changed.',
    producer: { entityType: 'recurring_schedule', operation: 'update' },
    wireName: 'recurring.updated',
    status: 'stable',
    introducedIn: 'lab-edits-01',
    consumers: everywhere,
    notes:
      'Payload carries kind, title, frequency, status and how many bookings were cancelled to be made again.',
  },
])

export const LAB_EDITS_EVENT_LABELS: Readonly<Record<string, string>> =
  Object.freeze({
    'resource.updated': 'Something bookable is changed or archived',
    'recurring.updated': 'A repeating booking or experiment is changed',
  })
