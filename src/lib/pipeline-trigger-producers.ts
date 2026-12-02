/**
 * Which catalogue events can start a pipeline, and the change-event pair each
 * one is read from. Server and test code only: it needs the full event
 * catalogue. A page that lists or checks trigger events reads the short list
 * written from this (`event-names.gen.ts`, via `event-names.ts`).
 */
import { EVENT_CATALOGUE, eventByName } from './event-catalogue'
import type { EventCatalogueEntry, PayloadCondition } from './event-catalogue'
import { normalizeTriggerEventName } from './pipeline-schedule'

/** Catalogue families whose stable events can trigger pipelines. */
const TRIGGERABLE_FAMILY = new Set(['record', 'dataset', 'notebook', 'sheet'])

/**
 * A stable event can trigger a pipeline when its family is triggerable, or
 * when the catalogue marks it a pipeline consumer. An event that shares its
 * producer pair with others and is told apart by a payload test (`when`) is a
 * trigger only when the catalogue marks it a pipeline consumer; the sweep
 * applies the test.
 */
function isTriggerable(entry: EventCatalogueEntry): boolean {
  if (entry.producer?.when !== undefined) return entry.consumers.pipeline

  return TRIGGERABLE_FAMILY.has(entry.family) || entry.consumers.pipeline
}

/** Every catalogue event a pipeline event trigger can subscribe to. */
export function triggerableEvents(): EventCatalogueEntry[] {
  return EVENT_CATALOGUE.filter(
    (entry) =>
      entry.status === 'stable' &&
      entry.producer !== null &&
      isTriggerable(entry),
  )
}

/**
 * Producer pair behind a trigger event name, or null when the name is not a
 * triggerable catalogue event. The sweep derives its change_events filter
 * from this — never from a hardcoded entity_type/operation pair.
 */
// oxlint-disable-next-line anti-slop/no-unknown-parameters -- This stored-event lookup immediately delegates raw name decoding to the canonical normalizer before accessing producer metadata.
export function producerForTriggerEvent(name: unknown): {
  entityType: string
  operation: string
  /** Narrows the pair to this event: a payload key that must (or must not) equal a value. */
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
