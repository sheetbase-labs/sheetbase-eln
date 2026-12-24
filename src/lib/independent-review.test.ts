import { describe, expect, it } from 'vitest'

import {
  independentReviewerCount,
  onlyTheAuthorReviews,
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

describe('a review only the author would give', () => {
  it('is flagged in a regulated lab, and only when nobody else is a reviewer', () => {
    const regulated = (reviewerIds: string[]) =>
      onlyTheAuthorReviews({ regulated: true, authorId: 'a', reviewerIds })

    expect(regulated(['a'])).toBe(true)
    expect(regulated(['a', 'b'])).toBe(false)
    expect(regulated([])).toBe(false)
    expect(
      onlyTheAuthorReviews({
        regulated: false,
        authorId: 'a',
        reviewerIds: ['a'],
      }),
    ).toBe(false)
  })
})
