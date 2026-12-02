// @vitest-environment jsdom
import { runInThisContext } from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { STARTER_READS_GLOBAL } from './early-reads'
import starter from './starter-reads.json'
import {
  IDS_GLOBAL,
  starterReadsFor,
  starterScriptFor,
  USER_MARK,
  WORKSPACE_MARK,
} from './starter-reads'

const ids = {
  user: '00000000-0000-4000-8000-000000000001',
  workspace: '00000000-0000-4000-8000-000000000002',
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i

/** What the script left on the page under `name`, read as `schema` says. */
const left = <T>(name: string, schema: z.ZodType<T>): T | undefined =>
  schema.optional().parse(Object.getOwnPropertyDescriptor(window, name)?.value)

afterEach(() => {
  Reflect.deleteProperty(window, STARTER_READS_GLOBAL)
  Reflect.deleteProperty(window, IDS_GLOBAL)
})

describe('starter reads', () => {
  it('covers Home and keeps to reads every person makes', () => {
    expect(starter.pages['/'].length).toBeGreaterThan(10)

    for (const reads of Object.values(starter.pages)) {
      for (const read of reads) {
        const text = `${read.path}\n${'body' in read ? read.body : ''}`

        // Another record's id, or a date, would only ever be right once.
        expect(text).not.toMatch(UUID)
        expect(text).not.toMatch(/20\d\d-\d\d-\d\d/)
      }
    }
  })

  it('fills the person and the lab in', () => {
    const reads = starterReadsFor('/', ids)
    const text = JSON.stringify(reads)

    expect(text).toContain(ids.user)
    expect(text).toContain(ids.workspace)
    expect(text).not.toContain(USER_MARK)
    expect(text).not.toContain(WORKSPACE_MARK)
  })

  it('has none for nobody, for a record page or for a page it does not know', () => {
    expect(starterReadsFor('/', null)).toEqual([])
    expect(
      starterReadsFor('/experiments/11111111-1111-4111-8111-111111111111', ids),
    ).toEqual([])
    expect(starterReadsFor('/no-such-page', ids)).toEqual([])
  })

  it('leaves the reads and the ids where the early-reads script looks', () => {
    runInThisContext(starterScriptFor('/', ids))

    expect(
      left(
        STARTER_READS_GLOBAL,
        z.array(
          z.object({
            method: z.string(),
            path: z.string(),
            headers: z.record(z.string(), z.string()),
            body: z.string().optional(),
          }),
        ),
      ),
    ).toEqual(starterReadsFor('/', ids))
    expect(
      left(IDS_GLOBAL, z.object({ user: z.string(), workspace: z.string() })),
    ).toEqual(ids)
  })

  it('writes nothing for nobody and only the ids for a page without a list', () => {
    expect(starterScriptFor('/', null)).toBe('')
    runInThisContext(starterScriptFor('/no-such-page', ids))
    expect(Reflect.has(window, STARTER_READS_GLOBAL)).toBe(false)
    expect(
      left(IDS_GLOBAL, z.object({ user: z.string(), workspace: z.string() })),
    ).toEqual(ids)
  })

  it('cannot close the script tag it sits in', () => {
    expect(starterScriptFor('/', ids)).not.toContain('<')
  })
})
