import { describe, expect, it } from 'vitest'

import { splitHelp } from './help-text'

describe('splitHelp', () => {
  it('keeps short text whole', () => {
    expect(splitHelp('Pick a dataset.')).toEqual({
      short: 'Pick a dataset.',
      more: null,
    })
  })

  it('shows the first sentence and moves the rest to the hover', () => {
    expect(
      splitHelp(
        'Say what it should do in plain English. The assistant drafts the inputs, steps and output for you to check before anything is saved.',
      ),
    ).toEqual({
      short: 'Say what it should do in plain English.',
      more: 'The assistant drafts the inputs, steps and output for you to check before anything is saved.',
    })
  })

  it('leaves a single long sentence whole', () => {
    const one = `${'word '.repeat(30)}end.`
    expect(splitHelp(one).more).toBeNull()
  })
})
