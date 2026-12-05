import { Pool } from 'pg'
import type { PoolClient } from 'pg'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PooledClient } from './pool.server'

const release = vi.fn()
const clientQuery = vi.fn()

let caseId = 0

async function run(statements: Array<string | { text: string }>) {
  caseId += 1

  const client = new PooledClient({
    connectionString: `postgresql://test/case-${caseId}`,
  })

  await client.connect()

  for (const statement of statements) {
    // SAFETY: the stub client accepts both SQL strings and query configs
    await client.query(statement as string)
  }

  await client.end()

  return release.mock.calls[0]?.[0]
}

beforeEach(() => {
  release.mockReset()
  clientQuery.mockReset()
  clientQuery.mockResolvedValue({ rows: [] })

  const stub: Pick<PoolClient, 'query' | 'release'> = {
    query: clientQuery,
    release,
  }

  vi.spyOn(Pool.prototype, 'connect').mockImplementation(() =>
    // SAFETY: PooledClient only uses query and release
    Promise.resolve(stub as PoolClient),
  )
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('PooledClient transaction tracking', () => {
  it('releases cleanly after a committed transaction', async () => {
    expect(await run(['BEGIN', 'SELECT 1', 'COMMIT'])).toBe(false)
  })

  it('destroys a connection left in an open transaction', async () => {
    expect(await run(['BEGIN', 'SELECT 1'])).toBe(true)
  })

  it.each([
    'ROLLBACK TO SAVEPOINT sb_pipeline_work',
    'ROLLBACK TO sb_pipeline_work',
    'ROLLBACK TRANSACTION TO SAVEPOINT sp',
    'ROLLBACK WORK TO SAVEPOINT sp',
  ])('keeps the transaction open after %s', async (rollbackTo) => {
    expect(await run(['BEGIN', 'SAVEPOINT sp', rollbackTo])).toBe(true)
  })

  it('releases cleanly when a savepoint rollback is followed by COMMIT', async () => {
    expect(
      await run([
        'BEGIN',
        'SAVEPOINT sb_pipeline_work',
        'ROLLBACK TO SAVEPOINT sb_pipeline_work',
        'COMMIT',
      ]),
    ).toBe(false)
  })

  it.each(['ROLLBACK', 'ROLLBACK WORK', 'ROLLBACK TRANSACTION', 'END'])(
    'closes the transaction on %s',
    async (close) => {
      expect(await run(['BEGIN', close])).toBe(false)
    },
  )
})

describe('PooledClient session state tracking', () => {
  it.each([
    'CREATE TEMP TABLE t (x int)',
    'CREATE TEMPORARY TABLE t (x int)',
    'CREATE LOCAL TEMP TABLE t (x int)',
  ])('marks the connection dirty for %s', async (ddl) => {
    expect(await run([ddl])).toBe(true)
  })

  it('does not mark ON COMMIT DROP temp tables dirty', async () => {
    expect(await run(['CREATE TEMP TABLE t (x int) ON COMMIT DROP'])).toBe(
      false,
    )
    release.mockReset()
    expect(
      await run([
        'CREATE TEMP TABLE t (\n  x int,\n  y text\n)\nON COMMIT DROP',
      ]),
    ).toBe(false)
  })

  it('tracks temp tables passed as a query config object', async () => {
    expect(await run([{ text: 'CREATE TEMP TABLE t (x int)' }])).toBe(true)
    release.mockReset()
    expect(
      await run([{ text: 'CREATE TEMP TABLE t (x int) ON COMMIT DROP' }]),
    ).toBe(false)
  })

  it('distinguishes SET LOCAL from SET ROLE', async () => {
    expect(await run(["SET LOCAL statement_timeout = '5s'"])).toBe(false)
    release.mockReset()
    expect(await run(['SET ROLE other'])).toBe(true)
  })
})
