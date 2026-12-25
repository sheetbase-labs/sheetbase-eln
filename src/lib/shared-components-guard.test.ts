import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

// SAFETY: plain JavaScript modules shared with the editor and commit hooks.
import { pluginScreens, scan } from '../../scripts/check-ui.mjs'
import { INDEX, RULES, findings } from '../../scripts/lib/ui-rules.mjs'

/**
 * Hand-rolled UI where a shared piece exists fails CI. The rules live in
 * scripts/lib/ui-rules.mjs so the same check runs in the editor hook, the
 * pre-commit hook and here. Each rule must flag the real code that slipped
 * through before (`pastCases`), which proves it would have caught it.
 */

const ROOT = process.cwd()

type Counts = Partial<Record<string, Partial<Record<string, number>>>>

type Reasons = Partial<Record<string, Partial<Record<string, string>>>>

const readJson = <T>(path: string): T =>
  // SAFETY: both lists are JSON of these shapes, checked entry by entry below.
  (existsSync(join(ROOT, path))
    ? JSON.parse(readFileSync(join(ROOT, path), 'utf8'))
    : {}) as T

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)

    if (statSync(path).isDirectory()) walk(path, out)
    else if (/\.(tsx|css)$/.test(entry)) out.push(relative(ROOT, path))
  }

  return out
}

const found: Partial<Record<string, Partial<Record<string, number[]>>>> = scan([
  ...walk(join(ROOT, 'src')),
  ...pluginScreens(),
])

const exceptions = readJson<Reasons>('src/lib/ui-exceptions.json')
const baseline = readJson<Counts>('src/lib/ui-baseline.json')

describe.each(RULES)('shared UI: $id', (rule) => {
  it(`flags the code that slipped through before (use ${rule.use})`, () => {
    for (const pastCase of rule.pastCases)
      expect(findings(rule, pastCase).length, pastCase).toBeGreaterThan(0)
  })

  it(`every other file uses ${rule.use}`, () => {
    const unexcused = Object.entries(found[rule.id] ?? {})
      .filter(
        ([file, lines]) =>
          !exceptions[rule.id]?.[file] &&
          (lines ?? []).length > (baseline[rule.id]?.[file] ?? 0),
      )
      .map(([file, lines]) => `${file}:${(lines ?? []).join(',')}`)

    expect(
      unexcused,
      `Use ${rule.use}. docs/ui-components.md lists every shared piece. Only the person may add an exception.`,
    ).toEqual([])
  })

  it('has no stale exceptions, and each says why the shared piece cannot do it', () => {
    const entries = Object.entries(exceptions[rule.id] ?? {})

    expect(
      entries.filter(([file]) => !found[rule.id]?.[file]).map(([f]) => f),
      'No longer hand-rolls it: remove the exception.',
    ).toEqual([])
    expect(
      entries
        .filter(([, reason]) => (reason ?? '').trim().length < 40)
        .map(([f]) => f),
      'Write why the shared piece cannot do this, in a sentence.',
    ).toEqual([])
  })

  it('the waiting list only shrinks: fixed files leave it', () => {
    const stale = Object.entries(baseline[rule.id] ?? {})
      .filter(
        ([file, count]) => (found[rule.id]?.[file]?.length ?? 0) < (count ?? 0),
      )
      .map(([file]) => file)

    expect(
      stale,
      'Fixed, so run `node scripts/check-ui.mjs --shrink` to take it off src/lib/ui-baseline.json.',
    ).toEqual([])
  })
})

describe('shared UI index', () => {
  it('names pieces that exist where it says', () => {
    const missing = INDEX.filter(
      ([, name, path]: string[]) =>
        !new RegExp(`export (function|const) ${name}\\b`).test(
          readFileSync(join(ROOT, path), 'utf8'),
        ),
    ).map(([, name, path]: string[]) => `${name} in ${path}`)

    expect(missing).toEqual([])
  })

  it('every rule and every exception names a known rule', () => {
    const ids = new Set(RULES.map((r: { id: string }) => r.id))

    expect(
      [...Object.keys(exceptions), ...Object.keys(baseline)].filter(
        (id) => !ids.has(id),
      ),
    ).toEqual([])
  })
})
