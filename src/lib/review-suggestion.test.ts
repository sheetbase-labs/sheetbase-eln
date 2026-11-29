import { describe, expect, it } from 'vitest'

import { encodeSuggestion, parseSuggestion } from './review-suggestion'

describe('review suggestion body', () => {
  it('round-trips a suggestion with a note', () => {
    const body = encodeSuggestion({
      quote: 'stirred for 5 min',
      replacement: 'stirred for 10 min',
      note: 'Matches the protocol.',
    })

    expect(parseSuggestion(body)).toEqual({
      quote: 'stirred for 5 min',
      replacement: 'stirred for 10 min',
      note: 'Matches the protocol.',
    })
  })

  it('keeps an empty replacement, which suggests removing the words', () => {
    const body = encodeSuggestion({ quote: 'twice', replacement: '', note: '' })

    expect(parseSuggestion(body)).toEqual({
      quote: 'twice',
      replacement: '',
      note: '',
    })
  })

  it('puts a multi-line selection on one line', () => {
    const body = encodeSuggestion({
      quote: 'one\ntwo',
      replacement: 'three',
      note: '',
    })

    expect(parseSuggestion(body)?.quote).toBe('one two')
  })

  it('leaves an ordinary comment alone', () => {
    expect(parseSuggestion('Please check the volume.')).toBeNull()
    expect(parseSuggestion('Suggested edit of the plan\nmore')).toBeNull()
  })
})
