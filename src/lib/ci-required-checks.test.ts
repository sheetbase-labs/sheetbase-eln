import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

/**
 * The ruleset for main requires checks by name. A skipped matrix job reports
 * one check under its raw name ("Unit and component tests (${{ matrix.shard }})"),
 * never under the shard names, so a pull request that skips one could not be
 * queued. Every required matrix check therefore has a twin job with the same
 * name and shards that runs only when Scope decided to skip the real one.
 */

const ROOT = process.cwd()

type Job = {
  name?: string
  if?: string
  steps?: { uses?: string; run?: string }[]
  strategy?: { matrix?: { shard?: string[] } }
}

// SAFETY: ci.yml is read as written; the shape below is what this test checks.
const workflow = parse(
  readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8'),
) as {
  jobs: Record<string, Job>
}

// SAFETY: the ruleset file is read as written; its rules are checked below.
const ruleset = JSON.parse(
  readFileSync(join(ROOT, '.github/rulesets/main-queue.json'), 'utf8'),
) as {
  rules: {
    type: string
    parameters?: { required_status_checks?: { context: string }[] }
  }[]
}

const required =
  ruleset.rules
    .find((rule) => rule.type === 'required_status_checks')
    ?.parameters?.required_status_checks?.map((check) => check.context) ?? []

function reported(job: Job): string[] {
  const name = job.name ?? ''

  if (!name.includes('${{ matrix.shard }}')) return [name]

  return (job.strategy?.matrix?.shard ?? []).map((shard) =>
    name.replace('${{ matrix.shard }}', shard),
  )
}

const jobs = Object.entries(workflow.jobs)

describe('required checks', () => {
  it('reads the ruleset', () => {
    expect(required.length).toBeGreaterThan(0)
  })

  it.each(required)('%s is reported by a job in ci.yml', (context) => {
    const owners = jobs.filter(([, job]) => reported(job).includes(context))

    expect(owners.length).toBeGreaterThan(0)
  })

  const sharded = jobs.filter(([, job]) =>
    (job.name ?? '').includes('${{ matrix.shard }}'),
  )

  const names = [...new Set(sharded.map(([, job]) => job.name))]

  it.each(names)(
    '%s has one real job and one twin that reports the same shards when it is skipped',
    (name) => {
      const group = sharded.filter(([, job]) => job.name === name)

      expect(group).toHaveLength(2)

      const twin = group.find(([id]) => id.endsWith('-skipped'))
      const real = group.find(([id]) => !id.endsWith('-skipped'))

      expect(twin).toBeDefined()
      expect(real).toBeDefined()
      expect(reported(twin![1])).toEqual(reported(real![1]))
      // The twin runs only after Scope succeeded, and tests nothing.
      expect(twin![1].if).toContain("needs.scope.result == 'success'")
      expect(twin![1].steps?.some((step) => step.uses !== undefined)).toBe(
        false,
      )
    },
  )
})
