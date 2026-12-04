import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const BASELINE = 27

const PLAIN_IDENTIFIER_PATTERN =
  /<span[^>]*mono[^>]*>\s*\{[^}]*(identifier|display_id|displayId)[^}]*\}/

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)

    if (statSync(path).isDirectory()) return sourceFiles(path)

    if (!path.endsWith('.tsx')) return []

    if (/\.(test|stories)\.tsx$/.test(path) || path.includes('/stories/'))
      return []

    return [path]
  })
}

describe('identifiers shown as plain text', () => {
  it('does not grow past the recorded baseline', () => {
    const found = sourceFiles('src').flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, index) =>
          PLAIN_IDENTIFIER_PATTERN.test(line) ? [`${file}:${index + 1}`] : [],
        ),
    )

    expect(
      found.length,
      `Plain-text identifiers went from ${BASELINE} to ${found.length}. Link the new one with ObjectLink:\n${found.join('\n')}`,
    ).toBeLessThanOrEqual(BASELINE)
  })
})
