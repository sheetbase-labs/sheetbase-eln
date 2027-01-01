import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { asShown, monthShown, seededReportId } from './design-dates'

const later = new Date('2026-12-26T12:00:00Z')

afterEach(() => vi.unstubAllEnvs())

describe('dates written inside demo text', () => {
  it('move with the clock sweep', () => {
    vi.stubEnv('SHEETBASE_NOW', '')
    expect(asShown('TB-02_turbidity_2026-09-24.csv', later)).toBe(
      'TB-02_turbidity_2026-12-25.csv',
    )
    expect(asShown('Results expected 29 Sep.', later)).toBe(
      'Results expected 30 Dec.',
    )
    expect(monthShown('2026-08-31', later)).toBe('December')
  })

  it('stay put when the clock is pinned', () => {
    vi.stubEnv('SHEETBASE_NOW', '2026-09-25T08:40:00Z')
    expect(asShown('harvested 20 Sep', later)).toBe('harvested 20 Sep')
    expect(monthShown('2026-08-31', later)).toBe('August')
  })

  it('are always wrapped, so none stays behind on the design week', () => {
    const months = 'Jul|Aug|Sep|Oct|July|August|September|October'

    // A quoted sentence or file name with a day in it, and what comes before it.
    const dated = new RegExp(
      `(asShown\\(\\s*)?(['"\`])(?:(?!\\2)[^\\n])*(?:\\b\\d{1,2} (?:${months})\\b|[_ ]2026-\\d{2}-\\d{2}[._ ][A-Za-z])(?:(?!\\2)[^\\n])*\\2`,
      'g',
    )

    const folder = join(process.cwd(), 'src/db/seed')

    const left = readdirSync(folder)
      .filter(
        (name) =>
          /^design.*\.ts$/.test(name) &&
          !name.includes('.test.') &&
          name !== 'design-dates.ts',
      )
      .flatMap((name) =>
        [...readFileSync(join(folder, name), 'utf8').matchAll(dated)].flatMap(
          (found) => (found[1] ? [] : [`${name}: ${found[0]}`]),
        ),
      )

    expect(left).toEqual([])
  })
})

describe('report numbers in the demo data', () => {
  it('follow the year the seed runs in, as the database numbers them', () => {
    expect(seededReportId(2, new Date('2026-12-31T23:59:59Z'))).toBe(
      'RPT-2026-0002',
    )
    expect(seededReportId(2, new Date('2027-01-01T00:00:00Z'))).toBe(
      'RPT-2027-0002',
    )
  })
})
