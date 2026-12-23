import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase } from './helpers'

let migrator: Client

beforeAll(async () => {
  ;({ migrator } = await prepareTestDatabase())
})

afterAll(async () => {
  await migrator.end()
})

async function accepts(type: string, text: string) {
  const result = await migrator.query<{ ok: boolean }>(
    'select internal.sheet_number_text_matches($1, $2) as ok',
    [type, text],
  )

  return result.rows[0]?.ok
}

describe('which text a number column accepts', () => {
  it('accepts results at a limit, as typed', async () => {
    for (const text of ['<0.5', '>100', '<LOD', '>ULOQ', '<1e-3', '<.5'])
      expect(await accepts('decimal', text), text).toBe(true)
    expect(await accepts('integer', '<5')).toBe(true)
    expect(await accepts('integer', '<LOD')).toBe(true)
  })

  it('still accepts a number typed with trailing zeros', async () => {
    expect(await accepts('decimal', '1.0')).toBe(true)
    expect(await accepts('integer', '12')).toBe(true)
  })

  it('refuses everything else', async () => {
    for (const text of ['<', '<0.5.1', '0.5<', '< 0.5', '<two words', 'abc'])
      expect(await accepts('decimal', text), text).toBe(false)
    expect(await accepts('integer', '<0.5')).toBe(false)
    expect(await accepts('text', '<0.5')).toBe(false)
  })
})
