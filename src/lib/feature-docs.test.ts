// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { FEATURES } from '#/features/index.gen'

/**
 * Feature/domain pages are hand-written; the coverage map is mechanical.
 * `features:` in a page's frontmatter claims the `src/features/<name>` folders
 * it describes. Every folder must appear exactly once, and each page must carry
 * the sections an agent needs. `pnpm check:docs` runs the same checks in CI;
 * this test keeps them in the unit layer too.
 */
const DIR = join(process.cwd(), 'docs/features')

function pages() {
  return readdirSync(DIR)
    .filter((file) => file.endsWith('.md') && file !== 'README.md')
    .sort()
}

function frontmatter(text: string): string {
  return /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ''
}

function claimedFeatures(file: string): string[] {
  const block = frontmatter(readFileSync(join(DIR, file), 'utf8'))
  const list = /^features:\s*\n((?:\s+-\s+.+\n?)+)/m.exec(block)?.[1] ?? ''

  return [...list.matchAll(/^\s+-\s+(.+)$/gm)].map((match) => match[1].trim())
}

describe('feature documentation coverage', () => {
  it('claims every feature exactly once', () => {
    const claims = pages().flatMap((file) =>
      claimedFeatures(file).map((name) => ({ file, name })),
    )

    const names = claims.map((claim) => claim.name)

    expect([...new Set(names)].sort()).toEqual(
      FEATURES.map((feature) => feature.name).sort(),
    )
    expect(new Set(names).size).toBe(names.length)

    for (const claim of claims)
      expect(
        FEATURES.some((feature) => feature.name === claim.name),
        `${claim.file} claims ${claim.name}`,
      ).toBe(true)
  })

  it('gives every page the sections an agent needs', () => {
    for (const file of pages()) {
      const text = readFileSync(join(DIR, file), 'utf8')

      expect(text, file).toMatch(/^title: .+$/m)
      expect(text, file).toMatch(/^description: .+$/m)
      expect(text, file).toContain('## Where the code is')
      expect(text, file).toContain('## Tests')
    }
  })

  it('lists every page in the docs index', () => {
    const index = readFileSync(join(process.cwd(), 'docs/README.md'), 'utf8')

    for (const file of pages()) expect(index).toContain(`features/${file}`)
  })

  it('does not describe a roadmap', () => {
    for (const file of pages())
      expect(readFileSync(join(DIR, file), 'utf8'), file).not.toMatch(
        /\broadmap/i,
      )
  })
})
