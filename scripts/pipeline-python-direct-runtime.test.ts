import { describe, expect, it } from 'vitest'

import { directImage, directRuntime } from './pipeline-python-direct.mjs'

// The app (src/lib/pipeline-python.server.ts) only accepts a runtime that is a
// name@sha256:<64 hex> digest. The direct runner once reported
// `image+environment` for plugin jobs, so Chemistry's structure search failed
// with "Python runner did not report a pinned runtime".
const DIGEST_IMAGE = /^[a-z0-9][a-z0-9./:_-]*@sha256:[a-f0-9]{64}$/

describe('directRuntime', () => {
  const image = directImage('python3')

  it('reports the base image for a job with no package environment', () => {
    expect(directRuntime(image, undefined)).toBe(image)
    expect(image).toMatch(DIGEST_IMAGE)
  })

  it('reports a pinned digest for a job in a package environment', () => {
    const runtime = directRuntime(image, 'pe-0123456789abcdef')

    expect(runtime).toMatch(DIGEST_IMAGE)
    expect(runtime).toBe(directRuntime(image, 'pe-0123456789abcdef'))
    expect(runtime).not.toBe(directRuntime(image, 'pe-fedcba9876543210'))
    expect(runtime).not.toBe(image)
  })
})
