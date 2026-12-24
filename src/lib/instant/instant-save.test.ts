import { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { defineInstantEntity } from './instant-entity'
import { createInstantSave } from './instant-save'

const toastError = vi.fn()

const tick = () => new Promise((r) => setTimeout(r, 0))

interface Row {
  id: string
  title: string
  version: number
}

const entity = defineInstantEntity<Row>({
  name: 'row',
  getKey: (row) => row.id,
  version: (row) => row.version,
})

// A fake server: one row, a version check like api.edit_sample's, and a
// latency we release by hand.
function server(start: Row) {
  let row = start
  const calls: { title: string; expected: number }[] = []
  const pending: (() => void)[] = []
  let refuse: Error | null = null

  return {
    get row() {
      return row
    },
    calls,
    refuseNext: (error: Error) => {
      refuse = error
    },
    // Someone else's save, straight to the server.
    otherEdit: (title: string) => {
      row = { ...row, title, version: row.version + 1 }

      return row
    },
    // Answer the oldest call, once it has been made.
    release: async () => {
      await vi.waitFor(() => expect(pending.length).toBeGreaterThan(0))
      pending.shift()!()
      await tick()
    },
    save: (title: string, expected: number) =>
      new Promise<Row>((resolve, reject) => {
        calls.push({ title, expected })
        pending.push(() => {
          if (refuse) {
            reject(refuse)
            refuse = null
          } else if (expected !== row.version) reject(new Error('stale'))
          else {
            row = { ...row, title, version: row.version + 1 }
            resolve(row)
          }
        })
      }),
  }
}

function setup(start: Row = { id: 'a', title: 'Start', version: 1 }) {
  const queryClient = new QueryClient()
  const store = entity.store(queryClient)
  const api = server(start)
  const failed = vi.fn()
  store.ingest([start])

  const save = createInstantSave(queryClient, entity, {
    key: () => 'a',
    apply: (draft, title: string) => {
      draft.title = title
    },
    save: (title, confirmed) => api.save(title, confirmed.version),
    row: (saved) => saved,
    describeError: (error) => `Not saved: ${error.message}`,
    report: toastError,
    onFailed: failed,
  })

  // Every title the screen showed, in order.
  const shown: string[] = [store.collection.get('a')!.title]
  store.collection.subscribeChanges(() => {
    const title = store.collection.get('a')?.title

    if (title && title !== shown.at(-1)) shown.push(title)
  })

  return { store, api, save, failed, shown }
}

beforeEach(() => toastError.mockReset())

describe('the shared save path', () => {
  it('shows the change at once and keeps it when the server agrees', async () => {
    const { store, api, save, shown } = setup()

    const done = save.run('Renamed')
    expect(store.collection.get('a')?.title).toBe('Renamed')
    await tick()
    expect(api.calls).toEqual([{ title: 'Renamed', expected: 1 }])

    await api.release()
    await done

    expect(store.confirmed('a')).toEqual({
      id: 'a',
      title: 'Renamed',
      version: 2,
    })
    // Never flicked back to the old title on the way.
    expect(shown).toEqual(['Start', 'Renamed'])
  })

  it('takes the change back, says why and hands back the input when refused', async () => {
    const { store, api, save, failed, shown } = setup()

    const done = save.run('Not allowed')
    expect(store.collection.get('a')?.title).toBe('Not allowed')

    api.refuseNext(new Error('You do not have access'))
    await api.release()
    await done

    expect(store.collection.get('a')?.title).toBe('Start')
    expect(toastError).toHaveBeenCalledWith('Not saved: You do not have access')
    expect(failed).toHaveBeenCalledWith(expect.any(Error), 'Not allowed')
    expect(shown).toEqual(['Start', 'Not allowed', 'Start'])
  })

  it('sends quick repeated edits one after another with the confirmed version', async () => {
    const { store, api, save, shown } = setup()

    const first = save.run('One')
    const second = save.run('Two')
    expect(store.collection.get('a')?.title).toBe('Two')

    await api.release()
    await first
    await api.release()
    await second

    expect(api.calls).toEqual([
      { title: 'One', expected: 1 },
      { title: 'Two', expected: 2 },
    ])
    expect(toastError).not.toHaveBeenCalled()
    expect(store.confirmed('a')?.title).toBe('Two')
    // What was typed, in order, and never back to an older value.
    expect(shown).toEqual(['Start', 'One', 'Two'])
  })

  it('keeps the guess on screen when someone else’s change lands mid-save', async () => {
    const { store, api, save } = setup()

    const done = save.run('Mine')
    // A live update arrives (someone else saved first).
    store.ingest([api.otherEdit('Theirs')])
    expect(store.collection.get('a')?.title).toBe('Mine')

    await api.release()
    await done

    // The server refused ours (stale version): theirs shows, ours is handed back.
    expect(store.collection.get('a')?.title).toBe('Theirs')
    expect(toastError).toHaveBeenCalledWith('Not saved: stale')
  })

  it('ignores a slow fetch that started before the save landed', async () => {
    const { store, api, save } = setup()
    const before = { ...api.row }

    const done = save.run('New')
    await api.release()
    await done

    store.ingest([before])
    expect(store.collection.get('a')?.title).toBe('New')
  })

  it('still saves when the guess changes nothing on screen', async () => {
    const { api, save } = setup()

    const done = save.run('Start')
    await tick()
    expect(api.calls).toEqual([{ title: 'Start', expected: 1 }])
    await api.release()
    await done

    expect(api.row.version).toBe(2)
  })
})
