import type { EventCatalogueEntry } from '#/lib/event-catalogue'

import { WEBHOOK_SSE_PIPELINE } from '../define'

const event = (
  entry: Pick<EventCatalogueEntry, 'name' | 'summary' | 'producer' | 'notes'>,
): EventCatalogueEntry => ({
  family: 'administration',
  wireName: entry.name,
  status: 'stable',
  introducedIn: 'plugin-store-01',
  consumers: WEBHOOK_SSE_PIPELINE,
  ...entry,
})

export const PLUGIN_STORE_EVENTS: readonly EventCatalogueEntry[] =
  Object.freeze([
    event({
      name: 'plugin_store.set',
      summary: 'A plugin’s stored value was set or changed.',
      producer: { entityType: 'plugin_store', operation: 'update' },
      notes:
        'Payload: `plugin`, `key`, `version` and `size_bytes`. The value itself is not sent; read it from `plugin_store`. Plugins do not react to this event, so a plugin cannot loop on its own store.',
    }),
    event({
      name: 'plugin_store.deleted',
      summary: 'A plugin’s stored value was removed.',
      producer: { entityType: 'plugin_store', operation: 'delete' },
      notes: 'Payload: `plugin`, `key`, `version` and `size_bytes`.',
    }),
  ])

export const PLUGIN_STORE_EVENT_LABELS = {
  'plugin_store.set': 'A plugin’s stored value is set',
  'plugin_store.deleted': 'A plugin’s stored value is removed',
} as const
