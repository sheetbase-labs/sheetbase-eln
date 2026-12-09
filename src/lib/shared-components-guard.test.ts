import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * Hand-rolled UI where a shared component exists fails CI unless the file is
 * listed in `shared-components-allowlist.json` with a reason a reviewer
 * accepted. The list can only shrink: a file that no longer offends must be
 * removed from it, and a new entry is a visible, reviewed change.
 *
 * Each rule carries a `pastCase`: real code that went wrong before. The rule
 * must flag it, which proves the check would have caught the mistake.
 */

const ROOT = process.cwd()
const ALLOWLIST = join(ROOT, 'src/lib/shared-components-allowlist.json')

const EXEMPT = ['src/components/ui/', 'src/components/reui/', 'src/stories/']

type Rule = {
  id: string
  use: string
  offends: (text: string) => boolean
  pastCase: string
}

const INPUT_OK =
  /type=["'{]+(file|hidden|color|checkbox|radio|range|date|datetime-local|time)/

function handRolledTextInput(text: string): boolean {
  for (const match of text.matchAll(/<input\b/g)) {
    const tag = text.slice(match.index, match.index + 600).split('/>')[0] ?? ''

    if (!INPUT_OK.test(tag)) return true
  }

  return false
}

/** A raw <button> styled to look like a Button or Chip: border or fill, rounding and padding. */
function looksLikeButton(text: string): boolean {
  for (const match of text.matchAll(
    /<button\b[^>]*?className=(?:"[^"]*"|\{[^}]*\})/g,
  )) {
    const classes = match[0]

    if (
      /rounded/.test(classes) &&
      /\bp[xy]-/.test(classes) &&
      /(border(?!-0)|bg-primary|bg-surface)/.test(classes) &&
      !/bg-transparent/.test(classes)
    )
      return true
  }

  return false
}

const RULES: Rule[] = [
  {
    id: 'select',
    use: 'Select or SearchableSelect',
    offends: (text) => /<select[\s>]/.test(text),
    pastCase: '<select className="rounded border" onChange={pick}>',
  },
  {
    id: 'table',
    use: 'Table (ui/table) or SheetGrid',
    offends: (text) => /(?<!["'`])<table[\s>]/.test(text),
    pastCase: '<table className="w-full text-sm"><thead>',
  },
  {
    id: 'textarea',
    use: 'Textarea (ui/textarea)',
    offends: (text) => /<textarea[\s>]/.test(text),
    pastCase:
      '<textarea value={text} rows={5} className="w-full resize-y rounded-md border border-border bg-surface px-2 py-1.5">',
  },
  {
    id: 'text-input',
    use: 'Input (ui/input)',
    offends: handRolledTextInput,
    pastCase:
      '<input value={summary} onChange={(e) => setSummary(e.target.value)} />',
  },
  {
    id: 'choice-input',
    use: 'Checkbox, RadioGroup or DateField',
    offends: (text) =>
      /<input[^>]*type=["'{]+(checkbox|radio|date|datetime-local|time|range)/.test(
        text,
      ),
    pastCase: '<input type="date" value={day} />',
  },
  {
    id: 'button',
    use: 'Button, IconButton or Chip',
    offends: looksLikeButton,
    pastCase:
      '<button type="button" className="cursor-pointer rounded-full border border-border bg-surface px-2.5 py-0.5 text-label">',
  },
  {
    id: 'dialog',
    use: 'Dialog or ConfirmDialog',
    offends: (text) => /role="dialog"|<dialog[\s>]/.test(text),
    pastCase: '<div role="dialog" aria-modal="true" className="fixed inset-0">',
  },
  {
    id: 'menu',
    use: 'DropdownMenu, Select or Command',
    offends: (text) => /role="(menu|listbox)"/.test(text),
    pastCase: '<ul role="listbox" className="absolute">',
  },
  {
    id: 'tabs',
    use: 'Tabs or OverflowTabs',
    offends: (text) => /role="tablist"/.test(text),
    pastCase: '<div role="tablist" className="flex gap-2">',
  },
  {
    id: 'progress',
    use: 'Progress',
    offends: (text) => /role="progressbar"/.test(text),
    pastCase: '<div role="progressbar" aria-valuenow={40}>',
  },
  {
    id: 'browser-dialogs',
    use: 'ConfirmDialog or toast',
    offends: (text) => /\bwindow\.(alert|confirm|prompt)\(/.test(text),
    pastCase: 'if (!window.confirm("Delete?")) return',
  },
  {
    id: 'dates',
    use: 'formatDate, formatDay or formatTime (lib/format-date)',
    offends: (text) => /\.toLocale(Date|Time)String\(/.test(text),
    pastCase: 'new Date(row.createdAt).toLocaleDateString()',
  },
]

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)

    if (statSync(path).isDirectory()) walk(path, out)
    else if (entry.endsWith('.tsx') && !/\.(test|stories)\./.test(entry))
      out.push(path)
  }

  return out
}

const files = walk(join(ROOT, 'src'))
  .map((file) => relative(ROOT, file))
  .filter((file) => !EXEMPT.some((prefix) => file.startsWith(prefix)))

function offenders(rule: Rule): string[] {
  return files.filter((file) =>
    rule.offends(readFileSync(join(ROOT, file), 'utf8')),
  )
}

type Allowlist = Record<string, Record<string, string>>

function readAllowlist(): Allowlist {
  // SAFETY: the file is JSON of this shape, guarded by the stale-entry test.
  return JSON.parse(readFileSync(ALLOWLIST, 'utf8')) as Allowlist
}

if (process.env.WRITE_SHARED_ALLOWLIST) {
  const previous = readAllowlist()
  const next: Allowlist = {}

  for (const rule of RULES) {
    next[rule.id] = {}

    for (const file of offenders(rule))
      next[rule.id][file] =
        previous[rule.id]?.[file] ??
        `Predates this rule. Move to ${rule.use}, or write the reason here.`
  }

  writeFileSync(ALLOWLIST, `${JSON.stringify(next, null, 2)}\n`)
}

describe.each(RULES)('shared components: $id', (rule) => {
  const allowed = readAllowlist()[rule.id] ?? {}

  it(`would have caught the past case (use ${rule.use})`, () => {
    expect(rule.offends(rule.pastCase)).toBe(true)
  })

  it(`only the justified files hand-roll it; everything else uses ${rule.use}`, () => {
    const unjustified = offenders(rule).filter((file) => !allowed[file])

    expect(
      unjustified,
      `Use ${rule.use}. If a shared component truly can't do this, add the file to src/lib/shared-components-allowlist.json under "${rule.id}" with the reason.`,
    ).toEqual([])
  })

  it('has no stale or unexplained allowlist entries', () => {
    const live = new Set(offenders(rule))

    const stale = Object.keys(allowed).filter((file) => !live.has(file))

    expect(stale, 'No longer hand-rolls it: remove the entry.').toEqual([])
    expect(
      Object.entries(allowed)
        .filter(([, reason]) => reason.trim().length < 12)
        .map(([file]) => file),
    ).toEqual([])
  })
})
