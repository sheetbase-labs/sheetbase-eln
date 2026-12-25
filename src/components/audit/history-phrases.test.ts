import { describe, expect, it } from 'vitest'

import type { TimelineEventWire } from '#/lib/sign-002'

import { changeEventPhrase, withoutTwins } from './history-phrases'

function change(
  eventType: string,
  operation: string,
  payload: NonNullable<TimelineEventWire['payload']> = {},
  ts = '2026-12-25T10:00:00.000Z',
): TimelineEventWire {
  return {
    type: 'change_event',
    id: `${eventType}-${operation}-${ts}`,
    seq: 1,
    ts,
    eventType,
    operation,
    actorUserId: 'u',
    title: `${eventType} ${operation}`,
    payload,
  }
}

describe('changeEventPhrase', () => {
  it('says what happened, not that an event was recorded', () => {
    expect(
      [
        change('record', 'restore'),
        change('sample_event', 'create', {
          operation: 'consume',
          quantityDelta: -2.5,
          quantityUnit: 'mL',
        }),
        change('sample_event', 'create', {
          operation: 'transfer',
          toLocation: 'Freezer 2',
        }),
        change('block', 'update', { type: 'sheet' }),
        change('record_link', 'link', { targetIdentifier: 'DS-0311' }),
      ].map(changeEventPhrase),
    ).toEqual([
      'Restored',
      'Withdrew 2.5 mL',
      'Moved to Freezer 2',
      'Edited sheet',
      'Linked DS-0311',
    ])
  })

  it('leaves other kinds to the generic wording', () => {
    expect(changeEventPhrase(change('incident', 'create'))).toBeNull()
  })
})

describe('withoutTwins', () => {
  it('lists one save of a sample once', () => {
    const own = change('sample_event', 'create', { operation: 'archive' })
    const later = change('record', 'archive', {}, '2026-12-25T11:00:00.000Z')

    expect(withoutTwins([own, change('record', 'archive'), later])).toEqual([
      own,
      later,
    ])
  })
})
