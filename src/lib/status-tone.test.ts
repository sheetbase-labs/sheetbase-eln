import { globSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

import { ladderTone, toneOf, workflowStatusTone } from './status-tone'

describe('ladderTone', () => {
  it('puts held and returned words on the needs-attention step', () => {
    expect(ladderTone('on_hold')).toBe('warn')
    expect(ladderTone('Returned')).toBe('warn')
    expect(ladderTone('changes-requested')).toBe('warn')
  })

  it('knows nothing of a word that is not on the ladder', () => {
    expect(ladderTone('mystery')).toBeNull()
    expect(ladderTone('constructor')).toBeNull()
  })

  it('gives everything that ended the same dot', () => {
    for (const word of [
      'archived',
      'cancelled',
      'retired',
      'withdrawn',
    ] as const)
      expect(toneOf(word)).toBe('stored')
  })
})

describe('workflowStatusTone', () => {
  const step = { category: 'active', setBy: null } as const

  it('draws a stopped step as needing attention, though it is filed under Active', () => {
    expect(workflowStatusTone({ ...step, key: 'in_progress' })).toBe('progress')
    expect(workflowStatusTone({ ...step, key: 'on_hold' })).toBe('warn')
    expect(workflowStatusTone({ ...step, key: 'returned' })).toBe('warn')
  })

  it('follows a renamed return step, and the category for a lab’s own words', () => {
    expect(
      workflowStatusTone({ ...step, key: 'back_to_bench', setBy: 'return' }),
    ).toBe('warn')
    expect(workflowStatusTone({ ...step, key: 'with_qa' })).toBe('progress')
    expect(
      workflowStatusTone({ key: 'on_hold', category: 'done', setBy: null }),
    ).toBe('ok')
  })
})

/** Pass, warn and fail are results of a check, not states of a thing. */
const CHECK_RESULTS = new Set([
  'src/components/contracts/contract-status.tsx',
  'src/components/scientific/status-badge.tsx',
])

describe('the one lookup', () => {
  it('is the only place that maps a status to a dot', () => {
    const own = globSync('src/**/*.{ts,tsx}').filter(
      (file) =>
        !/\.(test|stories)\./.test(file) &&
        !CHECK_RESULTS.has(file) &&
        /Record<\s*\w*(Status|Lifecycle)\w*(\['\w+'\])*,\s*Tone\s*>/.test(
          readFileSync(file, 'utf8'),
        ),
    )

    // A new status goes in src/lib/status-tone.ts; read it with toneOf().
    expect(own).toEqual(['src/lib/status-tone.ts'])
  })
})
