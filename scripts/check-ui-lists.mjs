#!/usr/bin/env node
// Guards the two lists that excuse hand-rolled UI, against the base branch.
//
//   node scripts/check-ui-lists.mjs origin/main
//
// - src/lib/ui-baseline.json (old findings waiting to be fixed) may only
//   shrink: no new file, no higher count.
// - src/lib/ui-exceptions.json may only gain an entry when the PR carries the
//   `ui-exception` label (LABELS env, comma separated), which only the person
//   adds. A new exception is a decision about the product, not a way past CI.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const base = process.argv[2] ?? 'origin/main'
const labels = (process.env.LABELS ?? '').split(',').map((l) => l.trim())

function atBase(path) {
  try {
    return JSON.parse(
      execFileSync('git', ['show', `${base}:${path}`], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }),
    )
  } catch {
    return null
  }
}

const now = (path) =>
  existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}

const problems = []

const baseBaseline = atBase('src/lib/ui-baseline.json')

if (baseBaseline) {
  for (const [rule, byFile] of Object.entries(now('src/lib/ui-baseline.json')))
    for (const [file, count] of Object.entries(byFile)) {
      const before = baseBaseline[rule]?.[file] ?? 0

      if (count > before)
        problems.push(
          `ui-baseline.json grew: ${rule} ${file} ${before} -> ${count}. Fix the new code with the shared piece instead.`,
        )
    }
}

// Before this list existed its entries lived in shared-components-allowlist.json.
const baseExceptions =
  atBase('src/lib/ui-exceptions.json') ??
  atBase('src/lib/shared-components-allowlist.json') ??
  {}

if (!labels.includes('ui-exception')) {
  for (const [rule, byFile] of Object.entries(
    now('src/lib/ui-exceptions.json'),
  ))
    for (const [file, reason] of Object.entries(byFile))
      if (!baseExceptions[rule]?.[file] && reason)
        problems.push(
          `ui-exceptions.json adds ${rule} ${file}. Only the person can approve an exception (the ui-exception label).`,
        )
}

if (problems.length) {
  console.error(problems.join('\n'))
  process.exit(1)
}
