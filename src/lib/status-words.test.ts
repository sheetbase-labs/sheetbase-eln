import { describe, expect, it } from 'vitest'
import { statusLadder } from '#/components/ui/status-ladder'
import { ladderTone, statusTone, statusWord } from './status-words'

describe('statusWord', () => {
  it('never shows a stored key', () => {
    expect(statusWord('active')).toBe('Active')
    expect(statusWord('in_review')).toBe('In review')
    expect(statusWord('under-review')).toBe('In review')
    expect(statusWord('on_hold')).toBe('On hold')
    expect(statusWord('awaiting_qc_sign_off')).toBe('Awaiting qc sign off')
    expect(statusWord(null)).toBe('—')
  })

  it('gives every status a ring', () => {
    expect(statusTone('approved')).toBe('ok')
    expect(statusTone('in_review')).toBe('review')
    expect(statusTone('failed')).toBe('bad')
    expect(statusTone('something_new')).toBe('none')
  })

  it('puts a further-along state no earlier on the ladder than the one before', () => {
    expect(statusTone('open')).toBe('progress')
    expect(statusTone('under investigation')).toBe('progress')
    expect(statusTone('declined')).toBe('stored')
  })

  it('maps every ladder tone to one distinct meaning', () => {
    const tones = statusLadder.map((step) => step.tone)

    expect(new Set(tones).size).toBe(tones.length)
  })
})

describe('ladderTone', () => {
  it('puts held and returned words on the needs-attention step', () => {
    expect(ladderTone('on_hold')).toBe('warn')
    expect(ladderTone('Returned')).toBe('warn')
  })

  it('knows nothing of a word that is not on the ladder', () => {
    expect(ladderTone('mystery')).toBeNull()
  })
})
