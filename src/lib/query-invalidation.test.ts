import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'

import { ROOT_CONTEXT_QUERY_KEY } from '#/lib/root-context-cache'
import {
  invalidateAssistantChanges,
  invalidateModelSchemaChange,
  invalidateRecordChange,
} from './query-invalidation'

function seeded() {
  const queryClient = new QueryClient()

  const keys = {
    root: ROOT_CONTEXT_QUERY_KEY,
    access: ['workspace-access', 'ws-1'],
    record: ['notebook', 'record', 'r1'],
    activity: ['notebook', 'activity', 'r1'],
    otherRecord: ['notebook', 'record', 'r2'],
    experiments: ['ui-port', 'experiments', 'ws-1'],
    protocols: ['ui-port', 'protocols', 'ws-1'],
    models: ['ui-port', 'models', 'list'],
    modelTypes: ['ui-port', 'model-types'],
    measurement: ['ui-port', 'measurement-tables'],
    home: ['home-counts', 'ws-1'],
    other: ['unrelated', 'thing'],
  } as const

  for (const key of Object.values(keys)) queryClient.setQueryData(key, 1)

  const stale = (key: readonly unknown[]) =>
    queryClient.getQueryState(key)?.isInvalidated === true

  return { queryClient, keys, stale }
}

describe('scoped invalidation', () => {
  it('invalidates a record change without touching root context or access', async () => {
    const { queryClient, keys, stale } = seeded()

    await invalidateRecordChange(queryClient, {
      recordId: 'r1',
      kind: 'experiment',
    })

    expect(stale(keys.record)).toBe(true)
    expect(stale(keys.activity)).toBe(true)
    expect(stale(keys.experiments)).toBe(true)
    expect(stale(keys.home)).toBe(true)
    expect(stale(keys.protocols)).toBe(false)
    expect(stale(keys.otherRecord)).toBe(false)
    expect(stale(keys.root)).toBe(false)
    expect(stale(keys.access)).toBe(false)
    expect(stale(keys.other)).toBe(false)
  })

  it('invalidates workspace collections for assistant changes only', async () => {
    const { queryClient, keys, stale } = seeded()

    await invalidateAssistantChanges(queryClient, ['sheetbase.record.update'])

    expect(stale(keys.record)).toBe(true)
    expect(stale(keys.experiments)).toBe(true)
    expect(stale(keys.home)).toBe(true)
    expect(stale(keys.root)).toBe(false)
    expect(stale(keys.access)).toBe(false)
    expect(stale(keys.other)).toBe(false)
  })

  it('invalidates the schema caches for a model change', async () => {
    const { queryClient, keys, stale } = seeded()

    await invalidateModelSchemaChange(queryClient, 'record-model')
    expect(stale(keys.modelTypes)).toBe(true)
    expect(stale(keys.models)).toBe(true)
    expect(stale(keys.measurement)).toBe(false)

    await invalidateModelSchemaChange(queryClient, 'dataset-schema')
    expect(stale(keys.measurement)).toBe(true)
    expect(stale(keys.root)).toBe(false)
    expect(stale(keys.access)).toBe(false)
    expect(stale(keys.other)).toBe(false)
  })
})
