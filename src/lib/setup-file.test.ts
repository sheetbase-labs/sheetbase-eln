import { describe, expect, it } from 'vitest'

import { DataClientError } from './data-client'
import { previewFailure } from './setup-file'

describe('previewFailure', () => {
  it('says permission was refused only when it was', () => {
    expect(
      previewFailure(new DataClientError('permission_denied', 'no', 403)),
    ).toBe('not-allowed')

    expect(
      previewFailure(new DataClientError('upstream_error', 'no', 403)),
    ).toBe('not-allowed')
  })

  it('says to wait when the server rate-limited the request', () => {
    expect(
      previewFailure(new DataClientError('rate_limited', 'slow down', 429)),
    ).toBe('busy')
  })

  it('gives a general failure for anything else', () => {
    expect(
      previewFailure(new DataClientError('server_error', 'boom', 500)),
    ).toBe('failed')

    expect(previewFailure(new Error('network down'))).toBe('failed')
  })
})
