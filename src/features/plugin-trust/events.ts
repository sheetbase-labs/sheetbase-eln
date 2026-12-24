import type { EventCatalogueEntry } from '#/lib/event-catalogue'

import { WEBHOOK_SSE_PIPELINE } from '../define'

const event = (
  entry: Pick<EventCatalogueEntry, 'name' | 'summary' | 'producer' | 'notes'>,
): EventCatalogueEntry => ({
  family: 'administration',
  wireName: entry.name,
  status: 'stable',
  introducedIn: 'lab-01',
  consumers: WEBHOOK_SSE_PIPELINE,
  ...entry,
})

export const PLUGIN_TRUST_EVENTS: readonly EventCatalogueEntry[] =
  Object.freeze([
    event({
      name: 'extension.trusted_key.added',
      summary: 'An administrator made a key trusted to sign plugins.',
      producer: {
        entityType: 'extension',
        operation: 'update',
        when: { key: 'change', equals: 'trusted_key_added' },
      },
      notes:
        'Payload: `keyId` and `name`. The key itself is not sent. This is also the audit record of the change.',
    }),
    event({
      name: 'extension.trusted_key.removed',
      summary: 'An administrator stopped trusting a key to sign plugins.',
      producer: {
        entityType: 'extension',
        operation: 'update',
        when: { key: 'change', equals: 'trusted_key_removed' },
      },
      notes:
        'Payload: `keyId` and `name`. Plugins the key signed stay on and show as signed by a key the lab no longer trusts.',
    }),
  ])

export const PLUGIN_TRUST_EVENT_LABELS = {
  'extension.trusted_key.added': 'A plugin signing key is trusted',
  'extension.trusted_key.removed': 'A plugin signing key is no longer trusted',
} as const
