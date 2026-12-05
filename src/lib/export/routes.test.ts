// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ExportRow } from './serializers'

vi.hoisted(() => {
  vi.stubEnv('DATABASE_URL', 'postgresql://test:test@localhost:5432/test')
  vi.stubEnv(
    'FORMULA_DATABASE_URL',
    'postgresql://test:test@localhost:5432/test',
  )
  vi.stubEnv('BETTER_AUTH_SECRET', 'test-secret-at-least-thirty-two-characters')
  vi.stubEnv('PGRST_JWT_SECRET', 'test-jwt-secret-at-least-thirty-two-chars')
})

afterAll(() => vi.unstubAllEnvs())

const receipt = vi.fn()

const { collectRowsUpTo, streamedRows } = await import('./routes')

function makeRows(count: number) {
  const state = { pulled: 0, returned: false }

  async function* generate(): AsyncGenerator<ExportRow> {
    try {
      for (let index = 0; index < count; index += 1) {
        state.pulled += 1
        yield { rowId: `row-${index}`, revision: 1, values: {} }
      }
    } finally {
      state.returned = true
    }
  }

  return { state, rows: generate() }
}

function exportOf(rows: AsyncIterable<ExportRow>) {
  return streamedRows({
    objectType: 'dataset',
    target: { workspaceId: 'ws-1', objectId: 'd-1' },
    format: 'csv',
    filename: 'd.csv',
    contentType: 'text/csv',
    context: {
      userId: 'u-1',
      workspaceId: 'ws-1',
      sessionId: 's-1',
      token: 't',
    },
    rows,
    recordReceipt: receipt,
    renderHeader: () => 'H\n',
    renderRow: (row) => `${row.rowId}\n`,
    renderFooter: () => 'F\n',
  })
}

beforeEach(() => {
  receipt.mockReset()
  receipt.mockResolvedValue(undefined)
})

describe('streamedRows', () => {
  it('pulls rows only as the consumer reads them', async () => {
    const { state, rows } = makeRows(1000)
    const reader = exportOf(rows).body!.getReader()

    await reader.read()
    await reader.read()
    await new Promise((resolve) => setTimeout(resolve, 5))

    expect(state.pulled).toBeLessThanOrEqual(3)
    await reader.cancel()
  })

  it('closes the source and records no receipt when cancelled', async () => {
    const { state, rows } = makeRows(1000)
    const reader = exportOf(rows).body!.getReader()

    await reader.read()
    await reader.read()
    await reader.cancel()

    expect(state.returned).toBe(true)
    expect(receipt).not.toHaveBeenCalled()
  })

  it('emits header, rows and footer, then records the exact row count', async () => {
    const { rows } = makeRows(3)
    const text = await exportOf(rows).text()

    expect(text).toBe('H\nrow-0\nrow-1\nrow-2\nF\n')
    expect(receipt).toHaveBeenCalledTimes(1)
    expect(receipt).toHaveBeenCalledWith(
      expect.objectContaining({ rowCount: 3, format: 'csv' }),
    )
  })
})

describe('collectRowsUpTo', () => {
  it('returns every row at or below the cap', async () => {
    const { rows } = makeRows(5)

    expect(await collectRowsUpTo(rows, 5, (row) => row.rowId)).toHaveLength(5)
  })

  it('returns null past the cap without draining the source', async () => {
    const { state, rows } = makeRows(1000)

    expect(await collectRowsUpTo(rows, 5, (row) => row)).toBeNull()
    expect(state.pulled).toBe(6)
    expect(state.returned).toBe(true)
  })
})
