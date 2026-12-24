import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * GitHub counts a skipped job as a passed check. scripts/ci-gate.sh is the
 * last step of the required "Build and scientific workflow" check and decides
 * which skips are allowed: any deep job on a pull request, and nothing in the
 * merge queue or on main when the change touches code.
 */

const SCRIPT = join(process.cwd(), 'scripts/ci-gate.sh')

const SERVER_JOBS = [
  'database',
  'api',
  'python-sdk',
  'typescript-sdk',
  'plugin-sdk',
  'python-sandbox',
  'sso',
  'install-upgrade',
]

const ALL_JOBS = ['static', 'unit', 'acceptance', ...SERVER_JOBS]

type Run = {
  event: string
  code: string
  server: string
  scope?: string
  results: Record<string, string>
}

function allWith(overrides: Record<string, string>) {
  return {
    ...Object.fromEntries(ALL_JOBS.map((job) => [job, 'success'])),
    ...overrides,
  }
}

function allSkipped() {
  return Object.fromEntries(ALL_JOBS.map((job) => [job, 'skipped']))
}

function run(input: Run) {
  const args = Object.entries(input.results).map(
    ([job, result]) => `${job}=${result}`,
  )

  const done = spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      EVENT: input.event,
      CODE: input.code,
      SERVER: input.server,
      SCOPE: input.scope ?? 'success',
    },
  })

  return { ok: done.status === 0, output: done.stdout }
}

describe('ci gate', () => {
  it('passes a queue run where everything ran and passed', () => {
    const done = run({
      event: 'merge_group',
      code: 'true',
      server: 'true',
      results: allWith({}),
    })

    expect(done.ok).toBe(true)
  })

  it.each(ALL_JOBS)(
    'fails a queue run on a code change when %s was skipped',
    (job) => {
      const done = run({
        event: 'merge_group',
        code: 'true',
        server: 'true',
        results: allWith({ [job]: 'skipped' }),
      })

      expect(done.ok).toBe(false)
      expect(done.output).toContain(job)
    },
  )

  it('fails a main run on a code change when a job was skipped', () => {
    const done = run({
      event: 'push',
      code: 'true',
      server: 'true',
      results: allWith({ database: 'skipped' }),
    })

    expect(done.ok).toBe(false)
  })

  it('lets a queue run skip the server jobs when only screens changed', () => {
    const results = allWith({})

    for (const job of SERVER_JOBS) results[job] = 'skipped'

    expect(
      run({ event: 'merge_group', code: 'true', server: 'false', results }).ok,
    ).toBe(true)
  })

  it('still needs static and unit when only screens changed', () => {
    const results = allWith({ unit: 'skipped' })

    expect(
      run({ event: 'merge_group', code: 'true', server: 'false', results }).ok,
    ).toBe(false)
  })

  it('lets a queue run skip everything when the change touches no code', () => {
    expect(
      run({
        event: 'merge_group',
        code: 'false',
        server: 'false',
        results: allSkipped(),
      }).ok,
    ).toBe(true)
  })

  it('lets a pull request leave the deep jobs to the queue', () => {
    const results = allSkipped()

    results.static = 'success'
    results.unit = 'success'

    expect(
      run({ event: 'pull_request', code: 'true', server: 'true', results }).ok,
    ).toBe(true)
  })

  it('does not let a pull request skip static or unit tests on a code change', () => {
    for (const job of ['static', 'unit']) {
      const done = run({
        event: 'pull_request',
        code: 'true',
        server: 'true',
        results: allWith({ [job]: 'skipped' }),
      })

      expect(done.ok).toBe(false)
    }
  })

  it.each([
    ['pull_request', 'failure'],
    ['pull_request', 'cancelled'],
    ['merge_group', 'failure'],
    ['merge_group', 'cancelled'],
    ['push', 'failure'],
  ])('fails a %s run when a job ended with %s', (event, result) => {
    for (const job of ALL_JOBS) {
      const done = run({
        event,
        code: 'true',
        server: 'true',
        results: allWith({ [job]: result }),
      })

      expect(done.ok, job).toBe(false)
    }
  })

  it('fails when Scope failed, because every other job is then skipped', () => {
    const done = run({
      event: 'pull_request',
      code: 'true',
      server: 'true',
      scope: 'failure',
      results: allSkipped(),
    })

    expect(done.ok).toBe(false)
  })
})
