import { createElement } from 'react'
import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { DataClient } from '#/lib/data-client'
import { filterToPostgrest } from '#/lib/list-filter'
import { decodeFilter } from '#/lib/search-filter'
import {
  EXPERIMENT_FILTER_COLUMNS,
  experimentStatusOptions,
  toExperimentListRow,
  useExperimentRecords,
  useExperimentTabCounts,
} from './experiments-data'

const { list, count } = vi.hoisted(() => ({
  list: vi.fn(),
  count: vi.fn(),
}))

const client: DataClient = {
  list,
  count,
  rpc: () => Promise.reject(new Error('unexpected rpc')),
  insert: () => Promise.reject(new Error('unexpected insert')),
  patch: () => Promise.reject(new Error('unexpected patch')),
  remove: () => Promise.reject(new Error('unexpected remove')),
}

function wrapper({ children }: { children: ReactNode }) {
  return createElement(
    QueryClientProvider,
    {
      client: new QueryClient({
        defaultOptions: { queries: { retry: false } },
      }),
    },
    children,
  )
}

beforeEach(() => vi.resetAllMocks())

const wire = {
  id: 'rec-1',
  project_id: 'p-1',
  identifier: 'EXP-0007',
  title: 'Plate reader run',
  status: 'in_progress',
  created_by_user_id: 'u-1',
  created_at: '2026-09-02T08:00:00.000Z',
  updated_at: '2026-10-11T12:01:43.921Z',
}

describe('toExperimentListRow', () => {
  it('carries the record’s own creation and update dates', () => {
    const row = toExperimentListRow(
      wire,
      new Map([['p-1', 'Process Development']]),
      new Map([['u-1', 'Tom H.']]),
    )

    expect(row.created).toBe('2026-09-02')
    expect(row.updated).toBe('2026-10-11')
    expect(row.project).toBe('Process Development')
    expect(row.owner).toBe('Tom H.')
  })

  it('tints an on-hold experiment and files it under the On hold tab', () => {
    const row = toExperimentListRow(
      { ...wire, status: 'on_hold' },
      new Map(),
      new Map(),
    )

    expect(row.status).toEqual({ tone: 'warn', label: 'On hold' })
    expect(row.statusTab).toBe('onhold')
  })

  it('lists every experiment status under exactly one status tab', () => {
    const statuses = [
      'draft',
      'planned',
      'in_progress',
      'returned',
      'in_review',
      'approved',
      'locked',
      'failed',
      'paused',
      'on_hold',
    ]

    expect(
      statuses.map(
        (status) =>
          toExperimentListRow({ ...wire, status }, new Map(), new Map())
            .statusTab,
      ),
    ).toEqual([
      'drafts',
      'planned',
      'inprogress',
      'inreview',
      'inreview',
      'approved',
      'approved',
      'approved',
      'onhold',
      'onhold',
    ])
  })
})

describe('useExperimentRecords', () => {
  it('reads the page the caller asked for, not a fixed cap', async () => {
    list.mockResolvedValue([])

    const { result } = renderHook(
      () =>
        useExperimentRecords('ws-1', { tab: 'all' }, 'updated', 600, client),
      { wrapper },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const query = list.mock.calls[0]?.[1]
    expect(query).toContain('limit=600')
    expect(query).toContain('kind=eq.experiment&deleted_at=is.null')
  })

  it('asks the database for the open tab, project, date window and search', async () => {
    list.mockResolvedValue([])

    const { result } = renderHook(
      () =>
        useExperimentRecords(
          'ws-1',
          {
            tab: 'inreview',
            projectId: 'p-1',
            since: '2026-10-01T00:00:00.000Z',
            query: '50% of_it',
            matchProjectIds: ['p-2'],
            matchOwnerIds: ['u-9'],
          },
          'updated',
          300,
          client,
        ),
      { wrapper },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const query = decodeURIComponent(list.mock.calls[0]?.[1])
    expect(query).toContain('archived_at=is.null')
    expect(query).toContain('status=in.(in_review,returned)')
    expect(query).toContain('project_id=eq.p-1')
    expect(query).toContain('updated_at=gte.2026-10-01T00:00:00.000Z')
    expect(query).toContain(
      'or=(identifier.ilike."*50\\\\% of\\\\_it*",title.ilike."*50\\\\% of\\\\_it*",project_id.in.(p-2),created_by_user_id.in.(u-9))',
    )
  })

  it('lists archived experiments only on the archived tab', async () => {
    list.mockResolvedValue([])

    const { result } = renderHook(
      () => useExperimentRecords('ws-1', { tab: 'archived' }, 'id', 50, client),
      { wrapper },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const query = list.mock.calls[0]?.[1]
    expect(query).toContain('archived_at=not.is.null')
    expect(query).toContain('order=created_at.desc,identifier_sort.desc')
  })
})

describe('useExperimentTabCounts', () => {
  it('counts every tab from one grouped read', async () => {
    list.mockResolvedValue([
      { status: 'in_progress', archived: false, total: 5, mine: 2 },
      { status: 'paused', archived: false, total: 1, mine: 0 },
      { status: 'on_hold', archived: false, total: '1', mine: '1' },
      { status: 'in_review', archived: false, total: 1, mine: 0 },
      { status: 'returned', archived: false, total: 1, mine: 0 },
      { status: 'approved', archived: false, total: 3, mine: 0 },
      { status: 'locked', archived: false, total: 2, mine: 0 },
      { status: 'failed', archived: false, total: 2, mine: 0 },
      { status: 'draft', archived: false, total: 1, mine: 0 },
      { status: 'planned', archived: false, total: 4, mine: 0 },
      { status: 'approved', archived: true, total: 2, mine: 1 },
    ])

    const { result } = renderHook(
      () => useExperimentTabCounts('u-1', {}, true, client),
      {
        wrapper,
      },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(result.current.data).toEqual({
      open: 14,
      all: 21,
      mine: 3,
      inprogress: 5,
      onhold: 2,
      inreview: 2,
      approved: 7,
      planned: 4,
      drafts: 1,
      archived: 2,
    })
    expect(list).toHaveBeenCalledTimes(1)
    expect(list.mock.calls[0]?.[0]).toBe('rpc/experiment_tab_counts')
    expect(list.mock.calls[0]?.[1]).toContain('p_user_id=u-1')
  })

  it('counts under the same filters the list reads with', async () => {
    list.mockResolvedValue([])

    const { result } = renderHook(
      () =>
        useExperimentTabCounts(
          'u-1',
          {
            projectId: 'p-1',
            since: '2026-10-01T00:00:00.000Z',
            query: 'plate',
            matchProjectIds: ['p-2'],
          },
          true,
          client,
        ),
      { wrapper },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    const query = decodeURIComponent(list.mock.calls[0]?.[1])
    expect(query).toContain('p_project_id=p-1')
    expect(query).toContain('p_since=2026-10-01T00:00:00.000Z')
    expect(query).toContain('p_query=plate')
    expect(query).toContain('p_match_project_ids={p-2}')
  })

  it('counts a status the table does not know in All only', async () => {
    list.mockResolvedValue([
      { status: 'mystery', archived: false, total: 2, mine: 2 },
    ])

    const { result } = renderHook(
      () => useExperimentTabCounts('u-1', {}, true, client),
      {
        wrapper,
      },
    )

    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.all).toBe(2)
    expect(result.current.data?.mine).toBe(2)
    expect(result.current.data?.inprogress).toBe(0)
  })
})

describe('experiment status filter', () => {
  it('offers each status name once', () => {
    const labels = experimentStatusOptions().map(({ label }) => label)

    expect(new Set(labels).size).toBe(labels.length)
  })

  it('finds experiments held under the old key as On hold', () => {
    const held = decodeFilter({ f: 'status', o: 'eq', v: 'on_hold' })

    expect(filterToPostgrest(held, EXPERIMENT_FILTER_COLUMNS)).toContain(
      'status.in.(on_hold,paused)',
    )
  })
})
