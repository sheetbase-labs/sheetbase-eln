import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string) =>
  readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('restore drill container', () => {
  // The drill builds from its own root directory, so it carries a copy of the
  // role bootstrap. A drift would restore into roles the live database lacks.
  it('bootstraps the same roles as the live database image', () => {
    expect(read('docker/restore-drill/00-roles.sh')).toBe(
      read('docker/db/init/00-roles.sh'),
    )
  })

  it('has valid POSIX shell', () => {
    const script = read('docker/restore-drill/drill.sh')

    expect(script.startsWith('#!/bin/sh\n')).toBe(true)
    expect(script).toContain('--exit-on-error')
    expect(script).toContain('--snapshot=')
  })
})
