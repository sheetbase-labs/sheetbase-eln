import { describe, expect, it } from 'vitest'

import type { ChangeEventWire } from './live-events'
import { liveKeysFor, registerLiveKeys } from './live-keys'

const event = (entityType: string): ChangeEventWire => ({
  id: 'e1',
  workspaceId: 'w1',
  sequence: 1,
  entityType,
  entityUuid: 'r1',
  operation: 'update',
  recordId: null,
  projectId: null,
  actorUserId: null,
  actorCredentialId: null,
  clientId: null,
  payload: {},
  createdAt: '2026-12-24T00:00:00Z',
})

describe('live keys', () => {
  it('gives the keys registered for the kind of change, and no others', () => {
    const off = registerLiveKeys(['thing', 'other'], (e) => [
      ['thing', e.entityUuid],
    ])

    const offElse = registerLiveKeys(['elsewhere'], () => [['elsewhere']])

    expect(liveKeysFor(event('thing'))).toEqual([['thing', 'r1']])
    expect(liveKeysFor(event('other'))).toEqual([['thing', 'r1']])
    expect(liveKeysFor(event('nothing'))).toEqual([])

    off()
    offElse()
    expect(liveKeysFor(event('thing'))).toEqual([])
  })
})
