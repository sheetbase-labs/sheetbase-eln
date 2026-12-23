import { describe, expect, it } from 'vitest'

import { resolveProjectChoices, withCurrent } from './project-choices'
import { parseChoiceLines } from '#/components/settings/project-choices-settings'

describe('project choices', () => {
  it('falls back to the default lists only for a list the lab has not set', () => {
    const resolved = resolveProjectChoices({ stages: ['Plan', 'Run'] })

    expect(resolved.stages).toEqual(['Plan', 'Run'])
    expect(resolved.modalities).toContain('Small molecule')
    expect(resolveProjectChoices(null).stages).toContain('Discovery')
  })

  it('keeps a value a project already holds even if the lab dropped it', () => {
    expect(withCurrent(['A', 'B'], 'C')).toEqual(['A', 'B', 'C'])
    expect(withCurrent(['A', 'B'], 'A')).toEqual(['A', 'B'])
    expect(withCurrent(['A'], '')).toEqual(['A'])
  })

  it('reads one choice per line without blanks or repeats', () => {
    expect(parseChoiceLines(' A \n\nB\nA\n')).toEqual(['A', 'B'])
  })
})
