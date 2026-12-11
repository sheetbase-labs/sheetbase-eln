import { describe, expect, it, vi } from 'vitest'

import {
  afterEnvironmentSaved,
  watchEnvironment,
} from './environment-watch.server'

describe('afterEnvironmentSaved', () => {
  it('re-indexes the plugin when its packages become ready', () => {
    const reindex = vi.fn(async () => undefined)
    const watch = vi.fn(async () => undefined)

    afterEnvironmentSaved('ready', 'w1', 'e1', {
      reindex,
      watch,
      failed: vi.fn(),
    })
    expect(reindex).toHaveBeenCalledWith('w1', 'e1')
    expect(watch).not.toHaveBeenCalled()
  })

  it('watches a build in progress, and does nothing for other states', () => {
    const reindex = vi.fn(async () => undefined)
    const watch = vi.fn(async () => undefined)

    afterEnvironmentSaved('building', 'w1', 'e1', {
      reindex,
      watch,
      failed: vi.fn(),
    })
    afterEnvironmentSaved('failed', 'w1', 'e1', {
      reindex,
      watch,
      failed: vi.fn(),
    })
    afterEnvironmentSaved('none', 'w1', 'e1', {
      reindex,
      watch,
      failed: vi.fn(),
    })
    expect(watch).toHaveBeenCalledTimes(1)
    expect(reindex).not.toHaveBeenCalled()
  })
})

describe('watchEnvironment', () => {
  const states = (...list: Array<string | null>) =>
    vi.fn(async () => list.shift() ?? 'building')

  it('checks the runner until the packages are ready, then stops', async () => {
    const refresh = states('building', 'building', 'ready')

    await watchEnvironment('w1', 'e-ready', {
      refresh,
      reindex: vi.fn(),
      wait: async () => undefined,
    })
    expect(refresh).toHaveBeenCalledTimes(3)
  })

  it('stops on a failed install and gives up after the try limit', async () => {
    const failed = states('building', 'failed')

    await watchEnvironment('w1', 'e-failed', {
      refresh: failed,
      reindex: vi.fn(),
      wait: async () => undefined,
    })
    expect(failed).toHaveBeenCalledTimes(2)

    const stuck = states()

    await watchEnvironment('w1', 'e-stuck', {
      refresh: stuck,
      reindex: vi.fn(),
      wait: async () => undefined,
      maxTries: 4,
    })
    expect(stuck).toHaveBeenCalledTimes(4)
  })

  it('does not start a second watch for the same plugin', async () => {
    const refresh = vi.fn(async () => 'ready')

    let release = () => {}

    const gate = new Promise<void>((done) => {
      release = done
    })

    const first = watchEnvironment('w1', 'e-twice', {
      refresh,
      reindex: vi.fn(),
      wait: () => gate,
    })

    await watchEnvironment('w1', 'e-twice', {
      refresh,
      reindex: vi.fn(),
      wait: async () => undefined,
    })
    release()
    await first
    expect(refresh).toHaveBeenCalledTimes(1)
  })
})
