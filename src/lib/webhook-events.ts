import type { z } from 'zod'

import { recordAddress } from './record-address'
import { EVENT_CATALOGUE, resolveEventAlias } from './event-catalogue'
import type { PayloadCondition } from './event-catalogue'

interface WireProducer {
  readonly operation: string
  readonly when?: PayloadCondition
  readonly wireName: string
}

const WIRE_PRODUCERS: ReadonlyMap<string, readonly WireProducer[]> = (() => {
  const byEntity = new Map<string, WireProducer[]>()

  for (const entry of EVENT_CATALOGUE) {
    if (entry.producer === null || entry.wireName === null) continue
    const list = byEntity.get(entry.producer.entityType) ?? []
    list.push({
      operation: entry.producer.operation,
      when: entry.producer.when,
      wireName: entry.wireName,
    })
    byEntity.set(entry.producer.entityType, list)
  }

  return byEntity
})()

export type ChangeEventPayload = Record<string, z.core.util.JSONType>

const DEFENSIVE_WIRE_MAP = new Map<string, ReadonlyMap<string, string>>([
  ['review_submission', new Map([['amend', 'notebook.amended']])],
])

export const STABLE_EVENT_TYPES: readonly string[] = Object.freeze(
  EVENT_CATALOGUE.flatMap((entry) =>
    entry.wireName === null ? [] : [entry.wireName],
  ),
)

function conditionHolds(
  condition: PayloadCondition | undefined,
  payload: ChangeEventPayload,
): boolean {
  if (condition === undefined) return true
  const value = payload[condition.key]

  if (condition.equals !== undefined) return value === condition.equals

  if (condition.notEquals !== undefined) return value !== condition.notEquals

  return true
}

export function mapEventType(
  entityType: string,
  operation: string,
  payload: ChangeEventPayload = {},
): string | null {
  const producers = WIRE_PRODUCERS.get(entityType) ?? []

  for (const producer of producers) {
    if (
      producer.operation === operation &&
      conditionHolds(producer.when, payload)
    )
      return producer.wireName
  }

  return DEFENSIVE_WIRE_MAP.get(entityType)?.get(operation) ?? null
}

export function matchesFilter(
  eventType: string,
  filter: readonly string[],
): boolean {
  if (filter.length === 0) return true
  const canonical = resolveEventAlias(eventType)

  return filter.some((entry) => resolveEventAlias(entry) === canonical)
}

export interface ChangeEventInput {
  id: string
  workspaceId: string
  sequence: number
  entityType: string
  entityUuid: string
  operation: string
  recordId: string | null
  projectId: string | null
  actorUserId: string | null
  actorCredentialId: string | null
  clientId: string | null
  payload: ChangeEventPayload
  createdAt: string
}

export interface WebhookEventPayload {
  schemaVersion: '1'

  eventType: string

  eventId: string

  sequence: number

  workspaceId: string

  entityUuid: string

  entityType: string

  operation: string

  recordId: string | null

  /** The record's lasting web address; null when the event has no record. */
  recordAddress: string | null

  projectId: string | null

  actorUserId: string | null
  actorCredentialId: string | null

  payload: ChangeEventPayload

  createdAt: string
}

export function buildEventPayload(
  event: ChangeEventInput,
  eventType: string,
  publicUrl?: string,
): WebhookEventPayload {
  return {
    schemaVersion: '1',
    eventType,
    eventId: event.id,
    sequence: event.sequence,
    workspaceId: event.workspaceId,
    entityUuid: event.entityUuid,
    entityType: event.entityType,
    operation: event.operation,
    recordId: event.recordId,
    recordAddress:
      publicUrl && event.recordId
        ? recordAddress(publicUrl, event.recordId)
        : null,
    projectId: event.projectId,
    actorUserId: event.actorUserId,
    actorCredentialId: event.actorCredentialId,
    payload: event.payload,
    createdAt: event.createdAt,
  }
}
