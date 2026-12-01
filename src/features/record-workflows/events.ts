/** Webhook, live feed and pipeline events for records changing status. */
import type { EventCatalogueEntry } from '#/lib/event-catalogue'

import { WEBHOOK_SSE_PIPELINE } from '../define'

export const RECORD_WORKFLOW_EVENTS: readonly EventCatalogueEntry[] =
  Object.freeze([
    {
      name: 'record.status_changed',
      family: 'record',
      wireName: 'record.status_changed',
      status: 'stable',
      introducedIn: 'workflows-01',
      consumers: WEBHOOK_SSE_PIPELINE,
      summary: 'A record moved to another status of its workflow.',
      producer: {
        entityType: 'record',
        operation: 'update',
        when: { key: 'effect', equals: 'status_changed' },
      },
      notes:
        'Payload: kind, status, category (`not_started`, `active`, `in_review`, `done` or `cancelled`), fromStatus, fromCategory, reason and workflowSource. Sent for every status change of a record that follows a workflow, whoever or whatever made it (a person, a review, a pipeline, an agent). `record.updated` is not sent for the same change.',
    },
  ])

export const RECORD_WORKFLOW_EVENT_LABELS = {
  'record.status_changed': 'A record changes status',
} as const
