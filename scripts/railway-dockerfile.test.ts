import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Both Docker-free Python runner images borrow node from a Node image and run
// it on a slim Python image. Node links libatomic, which that base lacks, so the
// runner crash-looped on the demo ("libatomic.so.1: cannot open shared object
// file") and the Chemistry plugin showed "Python packages: could not install".
const runners = [
  { file: 'Dockerfile.railway', marker: 'AS python-runner' },
  { file: 'Dockerfile.pipeline-python-direct', marker: 'python:3.12' },
]

describe.each(runners)('$file Python runner stage', ({ file, marker }) => {
  const stage = readFileSync(file, 'utf8')
    .split(/^FROM /m)
    .find((part) => part.includes(marker) && part.includes('COPY --from=node'))

  it('installs libatomic1 before it copies the node binary', () => {
    expect(stage).toBeDefined()
    const install = stage?.indexOf('libatomic1') ?? -1
    const copy = stage?.indexOf('COPY --from=node') ?? -1

    expect(install).toBeGreaterThan(-1)
    expect(copy).toBeGreaterThan(-1)
    expect(install).toBeLessThan(copy)
  })

  it('runs as a non-root user', () => {
    expect(stage).toMatch(/^USER 65532/m)
  })
})
