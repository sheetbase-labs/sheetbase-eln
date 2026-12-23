import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * CI skips the database, API, SDK, sign-in and install jobs when a pull
 * request changes only files under src/components, src/stories or
 * tests/browser (see the `server` output of the Scope job in ci.yml). That is
 * safe only while server-side code never reaches a component file. Code that
 * does is listed in scripts/ci-server-components.txt, and the Scope job treats
 * those files as server changes. This test keeps the list exact.
 */

const ROOT = process.cwd()
const LIST = join(ROOT, 'scripts/ci-server-components.txt')
const SERVER_ROOTS = [
  'src/lib',
  'src/db',
  'src/features',
  'tests/db',
  'tests/api',
  'tests/sso',
  'tests/python-sandbox',
  'scripts',
]

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (name === 'node_modules') continue
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx|mts|mjs)$/.test(name)) out.push(full)
  }
  return out
}

function resolveImport(from: string, spec: string): string | null {
  let base: string
  if (spec.startsWith('@/')) base = join(ROOT, 'src', spec.slice(2))
  else if (spec.startsWith('.')) base = resolve(dirname(from), spec)
  else return null
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    join(base, 'index.ts'),
    join(base, 'index.tsx'),
  ]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate
  }
  return null
}

function imports(file: string): string[] {
  const text = readFileSync(file, 'utf8')
  const specs = [
    ...text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g),
  ].map((match) => match[1] ?? '')

  return specs
    .map((spec) => resolveImport(file, spec))
    .filter((path): path is string => path !== null)
}

const isTestOrStory = (file: string) => /\.(test|stories)\.tsx?$/.test(file)

describe('server code and components', () => {
  it('lists every component file that server-side code reaches', () => {
    const seen = new Set<string>()
    const reached = new Set<string>()
    const queue: string[] = []

    for (const root of SERVER_ROOTS)
      for (const file of walk(join(ROOT, root)))
        if (!isTestOrStory(file) || root.startsWith('tests')) queue.push(file)

    while (queue.length > 0) {
      const file = queue.pop() as string
      if (seen.has(file)) continue
      seen.add(file)
      for (const target of imports(file)) {
        const rel = relative(ROOT, target)
        if (rel.startsWith('src/components/')) reached.add(rel)
        if (isTestOrStory(target)) continue
        if (rel.startsWith('src/components/') || !seen.has(target))
          queue.push(target)
      }
    }

    const listed = readFileSync(LIST, 'utf8')
      .split('\n')
      .filter((line) => line.trim() && !line.startsWith('#'))

    expect(
      [...reached].sort(),
      'update scripts/ci-server-components.txt: these component files are reached from server-side code, so a change to them must run the database, API and sign-in jobs',
    ).toEqual(listed.sort())
  })
})
