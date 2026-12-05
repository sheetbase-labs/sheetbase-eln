import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'

const ROOT = process.cwd()
const BROWSER_DIR = join(ROOT, 'tests', 'browser')

const WORKFLOW = z.object({
  jobs: z.object({
    acceptance: z.object({
      env: z.object({ BUILT_APP_TESTS: z.string() }),
      strategy: z.object({
        matrix: z.object({
          include: z.array(z.object({ files: z.string().optional() })),
        }),
      }),
      steps: z.array(z.object({ run: z.string().optional() })),
    }),
  }),
})

// Specs that CI deliberately does not run. Each is listed by name so that a
// new unrun file still fails the coverage check below.
const KNOWN_PARKED = new Set([
  // Selectors are stale after the screen redesign; needs a local Playwright pass.
  'tests/browser/import-flow.test.ts',
  // Selectors are stale after the screen redesign; needs a local Playwright pass.
  'tests/browser/journeys/auto-more.test.ts',
])

function words(value: string | undefined): string[] {
  return value?.trim().split(/\s+/).filter(Boolean) ?? []
}

// Reads the workflow as YAML, so a path that appears only in a comment is not
// counted as covered.
function acceptanceJob(yamlText: string) {
  return WORKFLOW.parse(parse(yamlText)).jobs.acceptance
}

function extractCoveredBrowserTargets(yamlText: string): string[] {
  const job = acceptanceJob(yamlText)

  return [
    ...words(job.env.BUILT_APP_TESTS),
    ...job.strategy.matrix.include.flatMap((entry) => words(entry.files)),
  ]
}

function runsSigningJourneys(yamlText: string): boolean {
  return acceptanceJob(yamlText).steps.some(
    (step) =>
      step.run !== undefined &&
      /pnpm exec playwright test --config playwright\.signatures\.config\.ts/.test(
        step.run,
      ),
  )
}

function browserTests(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)

    if (entry.isDirectory()) return browserTests(path)

    return entry.name.endsWith('.test.ts')
      ? [path.slice(ROOT.length + 1).replaceAll('\\', '/')]
      : []
  })
}

const workflowText = () =>
  readFileSync(join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8')

describe('browser tests in CI', () => {
  it('names every tests/browser file, or the folder it is in, in the acceptance job', () => {
    const named = extractCoveredBrowserTargets(workflowText())

    const missing = browserTests(BROWSER_DIR).filter(
      (file) =>
        !named.some(
          (name) =>
            file === name ||
            file.startsWith(name.endsWith('/') ? name : `${name}/`),
        ) &&
        file !== 'tests/browser/rev-03-signing.test.ts' &&
        !KNOWN_PARKED.has(file),
    )

    expect(missing).toEqual([])
  })

  it('does not count a path that is only mentioned in a YAML comment', () => {
    const yamlText = [
      'jobs:',
      '  acceptance:',
      '    strategy:',
      '      matrix:',
      '        include:',
      '          - name: one',
      '            files: tests/browser/real.test.ts',
      '          # tests/browser/commented-matrix.test.ts',
      '    env:',
      '      BUILT_APP_TESTS: >-',
      '        tests/browser/listed.test.ts',
      '      # tests/browser/commented-env.test.ts',
      '    steps:',
      '      # run: pnpm exec playwright test --config playwright.signatures.config.ts',
      '      - run: echo hello',
    ].join('\n')

    expect(extractCoveredBrowserTargets(yamlText)).toEqual([
      'tests/browser/listed.test.ts',
      'tests/browser/real.test.ts',
    ])
    expect(runsSigningJourneys(yamlText)).toBe(false)
  })

  it('runs the signing journeys in CI', () => {
    expect(runsSigningJourneys(workflowText())).toBe(true)
  })
})
