import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

const ROOT = process.cwd()

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)

    if (statSync(path).isDirectory()) walk(path, out)
    else if (/\.(ts|tsx)$/.test(entry) && !/\.(test|stories)\./.test(entry))
      out.push(path)
  }

  return out
}

const files = walk(join(ROOT, 'src/features')).concat(
  walk(join(ROOT, 'src/components')),
)

describe('record descriptions', () => {
  it('say Description, never Summary, on a record panel', () => {
    const offenders = files
      .filter((file) =>
        /['"`](studies|projects|experiments|contracts)\.(panel|record)\.summary/.test(
          readFileSync(file, 'utf8'),
        ),
      )
      .map((file) => relative(ROOT, file))

    expect(offenders).toEqual([])
  })

  it('are edited in place with RecordDescription, never an Input labelled description', () => {
    const offenders = files
      .filter((file) => /studies\/study-panel/.test(file))
      .filter((file) => {
        const text = readFileSync(file, 'utf8')

        return (
          !text.includes('RecordDescription') ||
          /label=\{t\('[^']*(summary|description)'\)\}/.test(text)
        )
      })
      .map((file) => relative(ROOT, file))

    expect(offenders).toEqual([])
  })

  it('use the shared Textarea; only these hand-built ones remain, each a special editor', () => {
    const allowed = [
      'src/components/ui/textarea.tsx',
      'src/components/pipelines/python-editor.tsx',
      'src/components/assist/chat/prompt-box.tsx',
      'src/components/comments/mention-textarea.tsx',
      'src/components/notebook/block-editor.tsx',
      'src/features/pipelines/board/board.tsx',
      'src/routes/records/$recordId/-notebook-page.tsx',
    ]

    const offenders = files
      .concat(walk(join(ROOT, 'src/routes')))
      .map((file) => relative(ROOT, file))
      .filter((file) => !allowed.includes(file))
      .filter((file) =>
        /<textarea[\s>]/.test(readFileSync(join(ROOT, file), 'utf8')),
      )

    expect(offenders).toEqual([])
  })
})
