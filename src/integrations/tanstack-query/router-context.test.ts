import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'

import { DataClientError, createDataClient } from '#/lib/data-client'

import {
  readFreshAfterInvalidation,
  refreshAfterWrites,
  shouldRetryQuery,
} from './router-context'

describe('shouldRetryQuery', () => {
  it('does not retry a request the server refused', () => {
    for (const status of [400, 401, 403, 404, 409, 422]) {
      expect(
        shouldRetryQuery(0, new DataClientError('x', 'refused', status)),
      ).toBe(false)
    }
  })

  it('retries timeouts, rate limits and server failures up to three times', () => {
    for (const status of [408, 429, 500, 502, 503]) {
      const error = new DataClientError('x', 'failed', status)
      expect(shouldRetryQuery(0, error)).toBe(true)
      expect(shouldRetryQuery(2, error)).toBe(true)
      expect(shouldRetryQuery(3, error)).toBe(false)
    }
  })

  it('retries a network failure', () => {
    expect(shouldRetryQuery(1, new TypeError('Failed to fetch'))).toBe(true)
  })
})

describe('readFreshAfterInvalidation', () => {
  function watchedRun() {
    let status = 'running'

    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Response.json([{ status }]),
    )

    const rows = createDataClient(fetchImpl)
    const qc = new QueryClient()
    readFreshAfterInvalidation(qc)

    const read = () => rows.list<{ status: string }>('runs', '?id=eq.1')

    const stops = ['run', 'copy'].map((name) =>
      new QueryObserver(qc, {
        queryKey: ['runs', name],
        queryFn: read,
      }).subscribe(() => undefined),
    )

    return {
      qc,
      fetchImpl,
      finish: () => {
        status = 'succeeded'
      },
      shown: () => qc.getQueryData<{ status: string }[]>(['runs', 'run']),
      stop: () => stops.forEach((stop) => stop()),
    }
  }

  it('reads again when a job ends within a second of the last read', async () => {
    const run = watchedRun()
    await vi.waitFor(() => expect(run.shown()).toEqual([{ status: 'running' }]))

    run.finish()
    await run.qc.invalidateQueries({ queryKey: ['runs'] })

    expect(run.shown()).toEqual([{ status: 'succeeded' }])
    run.stop()
  })

  it('sends a read shared by keys refreshed together once', async () => {
    const run = watchedRun()
    await vi.waitFor(() => expect(run.shown()).toBeDefined())
    run.fetchImpl.mockClear()

    await Promise.all([
      run.qc.invalidateQueries({ queryKey: ['runs', 'run'] }),
      run.qc.invalidateQueries({ queryKey: ['runs', 'copy'] }),
    ])

    expect(run.fetchImpl).toHaveBeenCalledTimes(1)
    run.stop()
  })
})

describe('refreshAfterWrites', () => {
  it('marks other caches stale after a write, but leaves editing caches alone', async () => {
    vi.useFakeTimers()
    const qc = new QueryClient()
    qc.setQueryData(['ui-port', 'experiments', 'w'], [1])
    qc.setQueryData(['work-items'], [1])
    qc.setQueryData(['notebook', 'blocks', 'r'], [1])
    qc.setQueryData(['sheet-instance', 'i'], [1])
    qc.setQueryData(['rev-007', 'revision', 'r1'], { frozen: true })
    qc.setQueryData(['rev-007', 'decisions', 's1'], [])
    const stop = refreshAfterWrites(qc, 50, 0)

    const rows = createDataClient(
      async () => new Response('[]', { status: 200 }),
    )

    await rows.patch('records', 'id=eq.1', { title: 'x' })
    await vi.advanceTimersByTimeAsync(60)
    expect(
      qc.getQueryState(['ui-port', 'experiments', 'w'])?.isInvalidated,
    ).toBe(true)
    expect(qc.getQueryState(['work-items'])?.isInvalidated).toBe(true)
    expect(qc.getQueryState(['notebook', 'blocks', 'r'])?.isInvalidated).toBe(
      false,
    )
    expect(qc.getQueryState(['sheet-instance', 'i'])?.isInvalidated).toBe(false)

    expect(qc.getQueryState(['rev-007', 'revision', 'r1'])?.isInvalidated).toBe(
      false,
    )
    expect(
      qc.getQueryState(['rev-007', 'decisions', 's1'])?.isInvalidated,
    ).toBe(true)
    stop()
    vi.useRealTimers()
  })

  it('asks the shell to reload counts after a write, but not after a notebook save', async () => {
    vi.useFakeTimers()
    const qc = new QueryClient()
    const heard = vi.fn()
    window.addEventListener('sheetbase:shell-refresh', heard)
    const stop = refreshAfterWrites(qc, 50, 0)

    const rows = createDataClient(
      async () => new Response('[]', { status: 200 }),
    )

    await rows.patch('blocks', 'id=eq.1', { content: 'x' })
    await vi.advanceTimersByTimeAsync(60)
    expect(heard).not.toHaveBeenCalled()
    await rows.patch('records', 'id=eq.1', { title: 'x' })
    await vi.advanceTimersByTimeAsync(60)
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
    window.removeEventListener('sheetbase:shell-refresh', heard)
    vi.useRealTimers()
  })
})
