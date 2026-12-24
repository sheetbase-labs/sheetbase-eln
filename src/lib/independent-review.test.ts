import { describe, expect, it } from 'vitest'

import {
  independentReviewerCount,
  reviewsThisRecord,
} from './independent-review'

const lab = (required: boolean, loaded = true, regulated = false) => ({
  required,
  regulated,
  loaded,
})

describe('who reviews a record', () => {
  it('lets the author review their own notebook only where independence is not asked for', () => {
    const own = { assigned: true, isAuthor: true }

    expect(reviewsThisRecord({ ...own, independence: lab(false) })).toBe(true)
    expect(reviewsThisRecord({ ...own, independence: lab(true) })).toBe(false)
    expect(
      reviewsThisRecord({ ...own, independence: lab(false, true, true) }),
    ).toBe(false)
    expect(reviewsThisRecord({ ...own, independence: lab(false, false) })).toBe(
      false,
    )
  })

  it('never makes someone who is not assigned a reviewer, and always an assigned colleague', () => {
    expect(
      reviewsThisRecord({
        assigned: false,
        isAuthor: false,
        independence: lab(false),
      }),
    ).toBe(false)
    expect(
      reviewsThisRecord({
        assigned: true,
        isAuthor: false,
        independence: lab(true),
      }),
    ).toBe(true)
  })
})

describe('reviewers other than the author', () => {
  it('counts them only where independence is asked for', () => {
    expect(independentReviewerCount(false, ['a'], 'a')).toBeUndefined()
    expect(independentReviewerCount(true, ['a'], 'a')).toBe(0)
    expect(independentReviewerCount(true, ['a', 'b'], 'a')).toBe(1)
  })
})
