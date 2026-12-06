import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { HELP_VISIBLE_MAX, splitHelp } from '#/lib/help-text'

/**
 * Visible helper copy (hint, help, description, intro) stays to one short
 * line: HelpText shows the first sentence and hides the rest in a hover.
 * This fails when that first sentence is itself too long to show.
 */
const DIR = join(process.cwd(), 'src/copy/en')

const ENTRY =
  /^\s*(\w*(?:[Hh]int|[Hh]elp|[Dd]escription|[Ii]ntro)|hint|help|description|intro):\s*'((?:[^'\\]|\\.)*)'/gm

const LIMIT = HELP_VISIBLE_MAX + 40

describe('visible help copy', () => {
  it('has no long first sentence', () => {
    const long = readdirSync(DIR)
      .filter((file) => file.endsWith('.ts'))
      .flatMap((file) =>
        [...readFileSync(join(DIR, file), 'utf8').matchAll(ENTRY)].flatMap(
          (match) => {
            const [, key = '', text = ''] = match
            const { short } = splitHelp(text.replaceAll("\\'", "'"))

            // Assistant tool descriptions are read by agents, not shown as help.
            return short.length > LIMIT && !key.endsWith('Description')
              ? [`${file} ${key} (${short.length})`]
              : []
          },
        ),
      )

    expect(long).toEqual([])
  })
})
