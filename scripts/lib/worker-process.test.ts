// @vitest-environment node

import { EventEmitter } from 'node:events'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  restartDelayMs,
  superviseWorker,
  webRoleForMode,
  workerModeFromEnv,
} from './worker-process.mjs'

class FakeChild extends EventEmitter {
  pid = 4242
  sent: Array<{ type: string; idle: boolean }> = []
  signals: string[] = []

  send(message: { type: string; idle: boolean }) {
    this.sent.push(message)

    return true
  }

  kill(signal: string) {
    this.signals.push(signal)
    queueMicrotask(() => this.emit('exit', null, signal))

    return true
  }
}

function fakeSpawn(role = 'worker') {
  const children: FakeChild[] = []

  const spawn = vi.fn(
    (
      _script: string,
      _args: string[],
      options: { env: Record<string, string> },
    ) => {
      const child = new FakeChild()
      children.push(child)
      expect(options.env.SHEETBASE_PROCESS_ROLE).toBe(role)

      return child
    },
  )

  return { spawn, children }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('worker mode', () => {
  it('runs background work in its own process unless told otherwise', () => {
    expect(workerModeFromEnv({})).toBe('child')
    expect(workerModeFromEnv({ SHEETBASE_WORKER: 'inline' })).toBe('inline')
    expect(workerModeFromEnv({ SHEETBASE_WORKER: 'external' })).toBe('external')
    expect(workerModeFromEnv({ SHEETBASE_WORKER: 'on-demand' })).toBe(
      'on-demand',
    )
    expect(workerModeFromEnv({ SHEETBASE_WORKER: 'nonsense' })).toBe('child')
  })

  it('leaves the web server doing everything only when inline', () => {
    expect(webRoleForMode('inline')).toBe('all')
    expect(webRoleForMode('child')).toBe('web')
    expect(webRoleForMode('external')).toBe('web')
    // A worker that only runs when needed leaves the light sweeps to the server.
    expect(webRoleForMode('on-demand')).toBe('sweeps')
  })

  it('backs off restarts from a second up to thirty seconds', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(restartDelayMs)).toEqual([
      1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000,
    ])
  })
})

describe('supervising the worker', () => {
  it('restarts a worker that stops, and stops it with the server', async () => {
    vi.useFakeTimers()
    const { spawn, children } = fakeSpawn()
    const log = vi.fn()
    // SAFETY: the fake implements the parts of ChildProcess the supervisor uses.
    const supervisor = superviseWorker({ env: {}, log, spawn: spawn as never })

    expect(children).toHaveLength(1)

    children[0]?.emit('exit', 1, null)
    await vi.advanceTimersByTimeAsync(1_000)

    expect(children).toHaveLength(2)
    expect(log).toHaveBeenCalledWith(
      'warn',
      'background worker stopped; restarting',
      expect.objectContaining({ code: 1, restartInMs: 1_000 }),
    )

    await supervisor.stop()

    expect(children[1]?.signals).toEqual(['SIGTERM'])
    await vi.advanceTimersByTimeAsync(60_000)
    expect(children).toHaveLength(2)
  })

  it('tells the worker when the install goes idle and when it is busy again', async () => {
    vi.useFakeTimers()
    const { spawn, children } = fakeSpawn()
    let idle = false

    const supervisor = superviseWorker({
      env: {},
      log: vi.fn(),
      // SAFETY: as above.
      spawn: spawn as never,
      idleGate: { isIdle: () => idle },
      timers: { setInterval, clearInterval },
    })

    idle = true
    await vi.advanceTimersByTimeAsync(5_000)
    idle = false
    await vi.advanceTimersByTimeAsync(5_000)
    await vi.advanceTimersByTimeAsync(5_000)

    expect(children[0]?.sent).toEqual([
      { type: 'idle', idle: true },
      { type: 'idle', idle: false },
    ])

    await supervisor.stop()
  })

  it('starts a worker only when woken, and leaves it stopped once it runs out of work', async () => {
    vi.useFakeTimers()
    const { spawn, children } = fakeSpawn('jobs')
    const log = vi.fn()

    const supervisor = superviseWorker({
      env: {},
      log,
      // SAFETY: as above.
      spawn: spawn as never,
      onDemand: true,
    })

    expect(children).toHaveLength(0)

    supervisor.wake()
    supervisor.wake()
    expect(children).toHaveLength(1)

    // It had no work left and exited cleanly: no restart.
    children[0]?.emit('exit', 0, null)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(children).toHaveLength(1)
    expect(log).toHaveBeenCalledWith(
      'info',
      'background worker stopped: no work left',
    )

    supervisor.wake()
    expect(children).toHaveLength(2)

    // A crash is still restarted, and a wake meanwhile does not start a second.
    children[1]?.emit('exit', 1, null)
    supervisor.wake()
    expect(children).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(children).toHaveLength(3)

    await supervisor.stop()
  })
})
