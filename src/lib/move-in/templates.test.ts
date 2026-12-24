import { describe, expect, it } from 'vitest'

import { checkMove } from './check'
import type { MoveFile, ValueChoice } from './check'
import { valueRowKey, valueRows } from './draft'
import { guessColumns, guessKind } from './guess'
import { MOVE_KINDS } from './kinds'
import { templateColumns, templateCsv, templateFileName } from './templates'

function readTemplate(kind: (typeof MOVE_KINDS)[number]): MoveFile {
  const [head = '', row = ''] = templateCsv(kind).split('\n')
  const headers = head.split(',')

  // Only quoted cells hold commas in a template, so split outside quotes.
  const cells = row
    .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
    .map((c) => c.replace(/^"|"$/g, ''))

  const name = templateFileName(kind)
  const found = guessKind(name, headers)

  return {
    id: kind,
    name,
    kind: found,
    headers,
    rows: [cells],
    columns: guessColumns(found, headers, [cells]).map(({ target, unit }) => ({
      target,
      unit,
    })),
  }
}

describe('move-in templates', () => {
  it('is read back as the kind it was made for, every column found', () => {
    for (const kind of MOVE_KINDS) {
      const file = readTemplate(kind)

      expect(file.kind).toBe(kind)
      // A column with nothing in it, such as Made from, is left out.
      expect(file.columns.map((c) => c.target)).toEqual(
        templateColumns(kind).map((c) =>
          c.example === '' ? 'skip' : c.target,
        ),
      )
    }
  })

  it('goes straight through the check once the values are matched', () => {
    const files = MOVE_KINDS.map(readTemplate)

    const choices = new Map<string, ValueChoice>(
      valueRows(files).map((row) => [
        valueRowKey(row),
        row.target === 'firstMadeBy'
          ? { kind: 'former-member', label: row.spellings[0] ?? '' }
          : { kind: 'new', label: row.spellings[0] ?? '' },
      ]),
    )

    const check = checkMove(files, {
      choices,
      fixes: new Map(),
      alreadyIn: new Map(),
    })

    expect(check.problems.map((p) => `${p.kind}:${p.code}`)).toEqual([])
    expect(check.needYou).toBe(0)
    expect(check.items.length).toBe(MOVE_KINDS.length)
  })
})
