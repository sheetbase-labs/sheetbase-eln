import type { EventCatalogueEntry } from '#/lib/event-catalogue'

import { WEBHOOK_SSE_PIPELINE } from '../define'

const event = (
  entry: Pick<EventCatalogueEntry, 'name' | 'summary' | 'producer' | 'notes'>,
): EventCatalogueEntry => ({
  family: 'administration',
  wireName: entry.name,
  status: 'stable',
  introducedIn: 'term-lists-01',
  consumers: WEBHOOK_SSE_PIPELINE,
  ...entry,
})

export const TERM_LIST_EVENTS: readonly EventCatalogueEntry[] = Object.freeze([
  event({
    name: 'term_list.created',
    summary: 'A shared term list was added.',
    producer: { entityType: 'term_list', operation: 'create' },
    notes: 'Payload is the list: `key`, `label`, `description`, `lifecycle`.',
  }),
  event({
    name: 'term_list.updated',
    summary: 'A shared term list was changed, archived or restored.',
    producer: { entityType: 'term_list', operation: 'update' },
    notes:
      'Archiving and restoring add `action` (`archived` or `restored`) to the payload.',
  }),
  event({
    name: 'term.added',
    summary: 'A term was added to a shared list.',
    producer: { entityType: 'term_list_term', operation: 'create' },
    notes:
      'Payload is the term: `term_list_id`, `key`, `label`, and its public term (`ontology`, `iri`) if linked.',
  }),
  event({
    name: 'term.updated',
    summary: 'A term was changed, retired or restored.',
    producer: { entityType: 'term_list_term', operation: 'update' },
    notes:
      'Retiring and restoring add `action` (`retired` or `restored`) to the payload.',
  }),
])

export const TERM_LIST_EVENT_LABELS = {
  'term_list.created': 'A shared term list is added',
  'term_list.updated': 'A shared term list is changed, archived or restored',
  'term.added': 'A term is added to a shared list',
  'term.updated': 'A term is changed, retired or restored',
} as const
