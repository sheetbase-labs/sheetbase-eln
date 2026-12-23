import type { EventCatalogueEntry } from '#/lib/event-catalogue'

import { WEBHOOK_SSE_PIPELINE } from '../define'

const event = (
  entry: Pick<EventCatalogueEntry, 'name' | 'summary' | 'producer' | 'notes'>,
): EventCatalogueEntry => ({
  family: 'administration',
  wireName: entry.name,
  status: 'stable',
  introducedIn: 'data-check-01',
  consumers: WEBHOOK_SSE_PIPELINE,
  ...entry,
})

export const DATA_CHECK_EVENTS: readonly EventCatalogueEntry[] = Object.freeze([
  event({
    name: 'data_check.fixed',
    summary: 'A finding of the data check was fixed.',
    producer: { entityType: 'data_check_fix', operation: 'create' },
    notes:
      'Payload is the fix: `check_key`, `subject_id` (the field), `before`, `after`, plus `model_key`, `model_name` and `field_label`.',
  }),
  event({
    name: 'data_check.fix_undone',
    summary: 'A fix from the data check was undone.',
    producer: { entityType: 'data_check_fix', operation: 'update' },
  }),
  event({
    name: 'data_check.dismissed',
    summary: 'A finding of the data check was dismissed.',
    producer: { entityType: 'data_check_dismissal', operation: 'create' },
    notes: 'Payload is the dismissal: `check_key` and `subject_id`.',
  }),
  event({
    name: 'data_check.restored',
    summary: 'A dismissed finding of the data check was brought back.',
    producer: { entityType: 'data_check_dismissal', operation: 'delete' },
  }),
])

export const DATA_CHECK_EVENT_LABELS = {
  'data_check.fixed': 'A data check finding is fixed',
  'data_check.fix_undone': 'A data check fix is undone',
  'data_check.dismissed': 'A data check finding is dismissed',
  'data_check.restored': 'A data check finding is brought back',
} as const
