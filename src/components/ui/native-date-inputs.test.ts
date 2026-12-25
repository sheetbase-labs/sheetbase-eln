import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)

    if (statSync(path).isDirectory()) walk(path, out)
    else if (entry.endsWith('.tsx') && !/\.(test|stories)\./.test(entry))
      out.push(path)
  }

  return out
}

describe('dates and times', () => {
  it('are picked with the shared DateField and TimeField, never the browser’s own', () => {
    const offenders = walk(join(ROOT, 'src'))
      .filter((file) =>
        /type=["'{]+(date|time|datetime-local)["'}]+/.test(
          readFileSync(file, 'utf8'),
        ),
      )
      .map((file) => relative(ROOT, file))

    expect(offenders).toEqual([])
  })
})
