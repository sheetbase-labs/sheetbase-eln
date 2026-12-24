import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'

import type { DataClient } from '#/lib/data-client'
import type { JsonObject } from '#/lib/workspace-admin'

import type { BulkSelection } from './bulk-selection'
import { RecordBulkBar } from './record-bulk-bar'
import type { BulkRun } from './record-bulk-bar'

const ids = ['r1', 'r2']

const selection: BulkSelection = {
  ids,
  count: ids.length,
  has: (id) => ids.includes(id),
  toggle: () => {},
  setMany: () => {},
  retain: () => {},
  replace: () => {},
  clear: () => {},
}

const refuse = () => Promise.reject(new Error('This test answers no read.'))

function fakeClient(rpcs: { name: string; args: JsonObject }[]): DataClient {
  return {
    // SAFETY: the rows are the target columns the bar's read asks for.
    list: <T,>() =>
      Promise.resolve(
        ids.map((id) => ({
          id,
          kind: 'sample',
          identifier: id.toUpperCase(),
          title: id,
          status: 'available',
          project_id: null,
          metadata_version: 5,
          archived_at: null,
          locked_at: null,
          properties: {},
        })) as T[],
      ),
    count: refuse,
    insert: refuse,
    patch: refuse,
    remove: refuse,
    rpc: (name, args) => {
      rpcs.push({ name, args })

      // SAFETY: the bar ignores what the archive call answers.
      return Promise.resolve(null as never)
    },
  }
}

afterEach(cleanup)

describe('RecordBulkBar with an instant list', () => {
  it('closes the dialog at once and sends each row at the version the person saw', async () => {
    const user = userEvent.setup()
    const rpcs: { name: string; args: JsonObject }[] = []
    const calls: string[][] = []
    let finish: () => void = () => {}

    const archive: BulkRun = (keys, save) => {
      calls.push([...keys])

      return new Promise((resolve) => {
        finish = () =>
          void save(new Map(keys.map((key) => [key, 9]))).then(resolve)
      })
    }

    render(
      <QueryClientProvider client={new QueryClient()}>
        <RecordBulkBar
          selection={selection}
          kind="sample"
          canWrite
          onChanged={() => {}}
          client={fakeClient(rpcs)}
          instant={{ archive, restore: archive }}
        />
      </QueryClientProvider>,
    )

    await user.click(screen.getByRole('button', { name: 'Archive' }))
    await user.click(await screen.findByRole('button', { name: /^Archive 2/ }))

    // Shown at once: the dialog is gone while the server hasn't answered.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls).toEqual([ids])
    expect(rpcs).toEqual([])

    finish()
    await waitFor(() => expect(rpcs).toHaveLength(2))
    expect(rpcs.map((call) => call.args.p_expected_metadata_version)).toEqual([
      9, 9,
    ])
  })
})
