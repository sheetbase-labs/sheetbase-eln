import type { EventCatalogueEntry } from '#/lib/event-catalogue'

import { WEBHOOK_SSE_PIPELINE } from '../define'

const event = (
  entry: Pick<EventCatalogueEntry, 'name' | 'summary' | 'producer' | 'notes'>,
): EventCatalogueEntry => ({
  family: 'administration',
  wireName: entry.name,
  status: 'stable',
  introducedIn: 'vocabulary-01',
  consumers: WEBHOOK_SSE_PIPELINE,
  ...entry,
})

export const VOCABULARY_EVENTS: readonly EventCatalogueEntry[] = Object.freeze([
  event({
    name: 'unit.created',
    summary: 'A unit was added to the workspace.',
    producer: { entityType: 'workspace_unit', operation: 'create' },
    notes: 'Payload is the unit: `symbol`, `aliases`, `dimension`, `factor`.',
  }),
  event({
    name: 'unit.updated',
    summary: 'A unit the workspace added was changed.',
    producer: { entityType: 'workspace_unit', operation: 'update' },
  }),
  event({
    name: 'unit.deleted',
    summary: 'A unit the workspace added was deleted.',
    producer: { entityType: 'workspace_unit', operation: 'delete' },
  }),
  event({
    name: 'storage_unit_type.created',
    summary: 'A kind of storage unit was added.',
    producer: { entityType: 'storage_unit_type', operation: 'create' },
    notes: 'Payload is the type: `key` and `label`.',
  }),
  event({
    name: 'storage_unit_type.updated',
    summary: 'A kind of storage unit was renamed.',
    producer: { entityType: 'storage_unit_type', operation: 'update' },
  }),
  event({
    name: 'storage_unit_type.deleted',
    summary: 'A kind of storage unit was deleted.',
    producer: { entityType: 'storage_unit_type', operation: 'delete' },
  }),
])

export const VOCABULARY_EVENT_LABELS = {
  'unit.created': 'A unit is added',
  'unit.updated': 'A unit is changed',
  'unit.deleted': 'A unit is deleted',
  'storage_unit_type.created': 'A storage unit type is added',
  'storage_unit_type.updated': 'A storage unit type is renamed',
  'storage_unit_type.deleted': 'A storage unit type is deleted',
} as const
