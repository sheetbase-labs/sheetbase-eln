import { describe, expect, it, vi } from 'vitest'

import {
  blocksForNewRun,
  partsForNewRun,
  setExperimentStatus,
  startExperimentRecord,
} from '#/lib/experiment-lifecycle'
import { DataClientError } from '#/lib/data-client'
import type { DataClient } from '#/lib/data-client'
import type { BlockWire } from '#/lib/notebook-data'

const block = (
  type: string,
  order: number,
  payload: BlockWire['payload'] = {},
) => ({ type, payload, payloadSchemaVersion: 1, order })

describe('partsForNewRun', () => {
  it('starts each part at its first kept block, with its day', () => {
    const blocks = [
      { ...block('rich_text', 1), partId: 'a' },
      { ...block('chart', 2), partId: 'a' },
      { ...block('rich_text', 3), partId: 'b' },
      { ...block('chart', 4), partId: 'c' },
    ]

    const points = partsForNewRun(
      blocks,
      [
        { id: 'a', title: 'Seed', dayOffset: 0 },
        { id: 'b', title: 'Dose', dayOffset: 3 },
        { id: 'c', title: 'Read', dayOffset: 5 },
      ],
      ['n1', 'n2'],
    )

    expect(points).toEqual([
      { title: 'Seed', first_block_id: 'n1', day_offset: 0 },
      { title: 'Dose', first_block_id: 'n2', day_offset: 3 },
    ])
  })
})

describe('blocksForNewRun', () => {
  it('keeps the writing and method in order and drops the results', () => {
    const kept = blocksForNewRun([
      block('chart', 3),
      block('rich_text', 2, { doc: 'method' }),
      block('analysis', 4),
      block('rich_text', 1, { doc: 'aim' }),
    ])

    expect(kept.map((b) => b.payload)).toEqual([
      { doc: 'aim' },
      { doc: 'method' },
    ])
    expect(kept.map((b) => b.order)).toEqual([1, 2])
  })

  it('unchecks checklist items so the run starts clean', () => {
    const [kept] = blocksForNewRun([
      block('checklist', 1, {
        items: [
          { id: 'a', text: 'Thaw', checked: true },
          { id: 'b', text: 'Spin', checked: true },
        ],
      }),
    ])

    expect(kept.payload.items).toEqual([
      { id: 'a', text: 'Thaw', checked: false },
      { id: 'b', text: 'Spin', checked: false },
    ])
  })

  it('never returns an empty notebook', () => {
    const kept = blocksForNewRun([block('chart', 1)])
    expect(kept).toHaveLength(1)
    expect(kept[0].type).toBe('rich_text')
  })
})

describe('status transitions', () => {
  function client() {
    const fake = {
      list: vi.fn(
        async (): Promise<{ metadata_version: number; status?: string }[]> => [
          { metadata_version: 7 },
        ],
      ),
      rpc: vi.fn(async () => undefined),
    }

    // SAFETY: both transitions below read the record version through `list` and

    return fake as typeof fake & DataClient
  }

  it('starts with the record’s current metadata version', async () => {
    const c = client()
    await startExperimentRecord(c, { recordId: 'r1' })
    expect(c.rpc).toHaveBeenCalledWith(
      'start_experiment',
      expect.objectContaining({
        p_record_id: 'r1',
        p_expected_metadata_version: 7,
        p_protocol_version_id: null,
      }),
    )
  })

  it('treats the server saying it is already started as done', async () => {
    const c = client()
    c.list.mockResolvedValue([{ metadata_version: 8 }])
    c.rpc.mockRejectedValue(
      new DataClientError(
        'SB109',
        'only a not-started experiment can start',
        400,
      ),
    )
    await expect(
      startExperimentRecord(c, { recordId: 'r1' }),
    ).resolves.toBeUndefined()
  })

  it('treats a refusal as done when the experiment is no longer a draft', async () => {
    const c = client()
    c.list
      .mockResolvedValueOnce([{ metadata_version: 8 }])
      .mockResolvedValueOnce([{ status: 'in_progress', metadata_version: 9 }])
    c.rpc.mockRejectedValue(
      new DataClientError('validation_error', 'cannot start', 400),
    )
    await expect(
      startExperimentRecord(c, { recordId: 'r1' }),
    ).resolves.toBeUndefined()
  })

  it('reports a refusal while the experiment is still a draft', async () => {
    const c = client()
    c.list
      .mockResolvedValueOnce([{ metadata_version: 8 }])
      .mockResolvedValueOnce([{ status: 'draft', metadata_version: 8 }])
    c.rpc.mockRejectedValue(
      new DataClientError('validation_error', 'cannot start', 400),
    )
    await expect(startExperimentRecord(c, { recordId: 'r1' })).rejects.toThrow(
      'cannot start',
    )
  })

  it('still reports any other refusal', async () => {
    const c = client()
    c.list.mockResolvedValue([{ metadata_version: 8 }])
    c.rpc.mockRejectedValue(new DataClientError('SB001', 'not allowed', 403))
    await expect(startExperimentRecord(c, { recordId: 'r1' })).rejects.toThrow(
      'not allowed',
    )
  })

  it('joins a start that is still running instead of asking again', async () => {
    const c = client()
    c.list.mockResolvedValue([{ metadata_version: 8, status: 'draft' }])

    let release: () => void = () => undefined

    c.rpc.mockImplementation(
      () =>
        new Promise<undefined>((resolve) => {
          release = () => resolve(undefined)
        }),
    )

    const first = startExperimentRecord(c, { recordId: 'r1' })
    const second = startExperimentRecord(c, { recordId: 'r1' })

    await vi.waitFor(() => expect(c.rpc).toHaveBeenCalledTimes(1))
    release()
    await Promise.all([first, second])
    expect(c.rpc).toHaveBeenCalledTimes(1)
    expect(c.list).toHaveBeenCalledTimes(1)
  })

  it('starts a draft', async () => {
    const c = client()
    c.list.mockResolvedValue([{ metadata_version: 8, status: 'draft' }])
    await startExperimentRecord(c, { recordId: 'r1' })
    expect(c.rpc).toHaveBeenCalledTimes(1)
  })

  it('puts on hold with the reason it was given', async () => {
    const c = client()
    await setExperimentStatus(c, {
      recordId: 'r1',
      status: 'on_hold',
      reason: ' Waiting on reagent ',
    })
    expect(c.rpc).toHaveBeenCalledWith(
      'set_experiment_status',
      expect.objectContaining({
        p_status: 'on_hold',
        p_reason: 'Waiting on reagent',
      }),
    )
  })
})
