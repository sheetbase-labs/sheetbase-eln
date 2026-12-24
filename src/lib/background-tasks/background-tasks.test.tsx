import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { BACKGROUND_THRESHOLD, isOpen, taskLine, taskTitle } from './client'
import type { BackgroundTask } from './client'
import {
  heldTaskIds,
  holdRecords,
  releaseRecords,
  useWithoutHeld,
} from './hold'

const base: BackgroundTask = {
  id: 't1',
  kind: 'archive',
  subject: 'samples',
  state: 'running',
  params: {},
  total: 200,
  done: 50,
  failed: 0,
  undoOfTaskId: null,
  undone: false,
  createdAt: '2026-09-25T08:40:00Z',
  finishedAt: null,
}

describe('background task helpers', () => {
  it('goes to the background only above 50 records', () => {
    expect(BACKGROUND_THRESHOLD).toBe(50)
  })

  it('treats queued, running and stopping as open', () => {
    expect(isOpen({ state: 'queued' })).toBe(true)
    expect(isOpen({ state: 'running' })).toBe(true)
    expect(isOpen({ state: 'stopping' })).toBe(true)
    expect(isOpen({ state: 'done' })).toBe(false)
    expect(isOpen({ state: 'stopped' })).toBe(false)
  })

  it('names the task and says what is going on', () => {
    const now = new Date('2026-09-25T08:41:00Z')

    expect(taskTitle(base)).toMatch(/archive/i)
    expect(taskLine(base, now)).toMatch(/50/)
    expect(
      taskLine(
        {
          ...base,
          state: 'done',
          done: 198,
          failed: 2,
          finishedAt: base.createdAt,
        },
        now,
      ),
    ).toMatch(/2/)
  })
})

describe('record hold', () => {
  it('hides held rows and gives them back on release', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    const { result } = renderHook(() => useWithoutHeld(rows, (r) => r.id))

    expect(result.current).toHaveLength(3)

    act(() => holdRecords('t1', ['a', 'b']))
    expect(result.current.map((r) => r.id)).toEqual(['c'])
    expect(heldTaskIds()).toEqual(['t1'])

    act(() => releaseRecords('t1'))
    expect(result.current).toHaveLength(3)
    expect(heldTaskIds()).toEqual([])
  })
})
