import { describe, expect, it } from 'vitest'

import { DataClientError } from './data-client'
import { refusalReason } from './refusal-reason'

const fallback = 'Could not do that. Try again.'

describe('refusalReason', () => {
  it('puts the terse locked and archived words into plain words', () => {
    expect(
      refusalReason(
        new DataClientError('validation_error', 'record is locked', 400),
        fallback,
      ),
    ).toBe('This notebook is locked, so it can’t be changed.')
    expect(
      refusalReason(
        new DataClientError('validation_error', 'project is archived', 400),
        fallback,
      ),
    ).toBe('This project is archived, so nothing in it can be changed.')
  })

  it('says a refusal for permission in plain words', () => {
    expect(
      refusalReason(
        new DataClientError('permission_denied', 'step not found', 403),
        fallback,
      ),
    ).toBe('You can’t change this notebook.')
  })

  it('says when someone else changed it first', () => {
    expect(
      refusalReason(
        new DataClientError('stale_version', 'Request failed.', 409),
        fallback,
      ),
    ).toContain('Someone else changed this first')
  })

  it('shows the server’s own sentence when it is readable', () => {
    const sentence =
      'This notebook is waiting for review, so it can’t be changed. Withdraw the submission to edit it.'

    expect(
      refusalReason(
        new DataClientError('validation_error', sentence, 400),
        fallback,
      ),
    ).toBe(sentence)
  })

  it('keeps the screen’s own words for anything it can’t read', () => {
    expect(refusalReason(new Error('Failed to fetch'), fallback)).toBe(fallback)
    expect(
      refusalReason(
        new DataClientError('server_error', 'Request failed.', 500),
        fallback,
      ),
    ).toBe(fallback)
  })
})
