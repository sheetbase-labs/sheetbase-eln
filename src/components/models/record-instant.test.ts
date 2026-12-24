import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import { createInstantSave } from '#/lib/instant'
import type { ChangeEventWire } from '#/lib/live-events'
import { liveKeysFor } from '#/lib/live-keys'

import type { RecordModelRecord } from './models-data'
import {
  recordEntity,
  recordFromWrite,
  recordGuess,
  recordWriteSchema,
} from './record-instant'

const record: RecordModelRecord = {
  id: 'r1',
  identifier: 'CL-1',
  title: 'HEK293',
  kind: 'cell_line',
  status: 'active',
  custom_fields: { passage: 4, medium: 'DMEM' },
  properties: null,
  tags: [],
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  archived_at: null,
  metadata_version: 3,
  model_version_id: 'mv1',
  model_version: { version: 2 },
}

describe('record store', () => {
  it('shows merged field values at once and keeps the joined model version after the save', async () => {
    const queryClient = new QueryClient()
    const store = recordEntity.store(queryClient)
    store.ingest([record])
    let release = () => {}
    const sent: number[] = []

    const save = createInstantSave(queryClient, recordEntity, {
      key: () => 'r1',
      apply: (draft, values: { passage: number }) =>
        recordGuess.fields(draft, values),
      save: async (values, confirmed) => {
        sent.push(confirmed.metadata_version ?? 0)
        await new Promise<void>((resolve) => {
          release = resolve
        })

        // The bare api.records row update_record_custom_fields returns.
        return recordWriteSchema.parse({
          id: 'r1',
          title: 'HEK293',
          status: 'active',
          tags: [],
          custom_fields: { ...confirmed.custom_fields, ...values },
          properties: null,
          updated_at: '2026-12-24T00:00:00Z',
          archived_at: null,
          metadata_version: 4,
          model_version_id: 'mv1',
          workspace_id: 'w1',
        })
      },
      row: recordFromWrite,
      describeError: (error) => error.message,
    })

    const done = save.run({ passage: 5 })

    expect(store.collection.get('r1')?.custom_fields).toEqual({
      passage: 5,
      medium: 'DMEM',
    })
    await new Promise((r) => setTimeout(r, 0))
    release()
    await done

    expect(sent).toEqual([3])
    expect(store.confirmed('r1')).toMatchObject({
      metadata_version: 4,
      custom_fields: { passage: 5, medium: 'DMEM' },
      model_version: { version: 2 },
    })
  })

  it("refetches a record's page and the record lists when someone else changes it", () => {
    const event: ChangeEventWire = {
      id: 'e1',
      workspaceId: 'w1',
      sequence: 1,
      entityType: 'record',
      entityUuid: 'r9',
      operation: 'update',
      recordId: 'r9',
      projectId: null,
      actorUserId: null,
      actorCredentialId: null,
      clientId: null,
      payload: {},
      createdAt: '2026-12-24T00:00:00Z',
    }

    const keys = liveKeysFor(event)

    expect(keys).toEqual(
      expect.arrayContaining([
        ['ui-port', 'record-models', 'record', 'r9'],
        ['ui-port', 'record-models', 'timeline', 'r9'],
        ['ui-port', 'record-models', 'records'],
      ]),
    )
  })
})
