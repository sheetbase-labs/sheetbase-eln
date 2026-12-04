import { EVENT_CATALOGUE, eventByName } from './event-catalogue'
import type { EventCatalogueEntry, PayloadCondition } from './event-catalogue'
import { normalizeTriggerEventName } from './pipeline-schedule'

const TRIGGERABLE_FAMILY = new Set(['record', 'dataset', 'notebook', 'sheet'])

function isTriggerable(entry: EventCatalogueEntry): boolean {
  if (entry.producer?.when !== undefined) return entry.consumers.pipeline

  return TRIGGERABLE_FAMILY.has(entry.family) || entry.consumers.pipeline
}

export function triggerableEvents(): EventCatalogueEntry[] {
  return EVENT_CATALOGUE.filter(
    (entry) =>
      entry.status === 'stable' &&
      entry.producer !== null &&
      isTriggerable(entry),
  )
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- This stored-event lookup immediately delegates raw name decoding to the canonical normalizer before accessing producer metadata.
export function producerForTriggerEvent(name: unknown): {
  entityType: string
  operation: string

  when?: PayloadCondition
} | null {
  const canonical = normalizeTriggerEventName(name)

  if (canonical === null) return null
  const producer = eventByName(canonical)?.producer

  if (!producer) return null

  const result: NonNullable<ReturnType<typeof producerForTriggerEvent>> = {
    entityType: producer.entityType,
    operation: producer.operation,
  }

  if (producer.when) result.when = producer.when

  return result
}
