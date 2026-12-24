import { describe, expect, it } from 'vitest'

import { parseDelimited } from '#/lib/import-parse'

import { checkMove, choiceKey, fixKey, valuesToMatch } from './check'
import type { MoveFile, ValueChoice } from './check'
import { guessColumns, guessKind } from './guess'
import type { MoveKind } from './kinds'
import {
  dateOrder,
  distinctValues,
  readDate,
  readQuantity,
  splitPlace,
} from './values'

const SAMPLES = `Sample ID,Sample Name,Type,Volume (uL),Freezer,Rack,Box,Position,Owner,Date Created,Parent ID,Barcode2
LG-00013,HEK293 p12 lysate,lysate,250 ul,Freezer A (-80),R2,Box 5,A2,Jane Smith,2019-04-03,LG-00012,
LG-00012,HEK293 p12 pellet,Cell pellet,500,Freezer A (-80),R2,Box 5,A1,j.smith@uni.ac.uk,03/04/2019,,
LG-00014,pUC19 miniprep,LYSATE,0.05 mL,-20 freezer,R1,Box 1,B3,m.okafor@uni.ac.uk,12/11/2020,,
LG-00016,,DNA,30,-20 freezer,R1,Box 1,B4,m.okafor@uni.ac.uk,2020-11-12,LG-09999,
LG-00017,Extra,DNA,lots,-20 freezer,R1,Box 1,B4,m.okafor@uni.ac.uk,25/12/2020,,`

const PEOPLE = `Full name,Email,Role
Jane Smith,j.smith@uni.ac.uk,PI
Mo Okafor,m.okafor@uni.ac.uk,Postdoc`

function fileFrom(
  id: string,
  name: string,
  text: string,
  kind?: MoveKind,
): MoveFile {
  const [headers, ...rows] = parseDelimited(text, ',')
  const k = kind ?? guessKind(name, headers)

  return {
    id,
    name,
    kind: k,
    headers,
    rows,
    columns: guessColumns(k, headers, rows).map(({ target, unit }) => ({
      target,
      unit,
    })),
  }
}

describe('guessing what a file holds', () => {
  it('names the kind from the file name, then from the columns', () => {
    expect(guessKind('samples_export_2026.csv', [])).toBe('samples')
    expect(guessKind('users.csv', [])).toBe('people')
    expect(guessKind('export (3).csv', ['Name', 'Email'])).toBe('people')
    expect(guessKind('export.csv', ['Freezer', 'Rack', 'Box'])).toBe('storage')
    expect(guessKind('export.csv', ['Name', 'Parent ID'])).toBe('samples')
  })

  it('matches a messy sample export column by column', () => {
    const file = fileFrom('s', 'samples_export_2026.csv', SAMPLES)

    expect(file.columns.map((c) => c.target)).toEqual([
      'oldId',
      'name',
      'type',
      'quantity',
      'storagePlace',
      'storagePlace',
      'storagePlace',
      'storagePlace',
      'firstMadeBy',
      'firstMadeOn',
      'madeFrom',
      'skip',
    ])
    expect(file.columns[3].unit).toBe('uL')
  })

  it('finds emails by their values even under an odd header', () => {
    const guesses = guessColumns(
      'people',
      ['Who', 'Contact'],
      [
        ['Jane', 'j@x.org'],
        ['Mo', 'm@x.org'],
      ],
    )

    expect(guesses.map((g) => g.target)).toEqual(['skip', 'email'])
  })
})

describe('values', () => {
  it('lists each different value once, whatever its case', () => {
    expect(distinctValues(['lysate', 'Lysate', 'LYSATE', 'DNA', ' '])).toEqual([
      { key: 'lysate', spellings: ['lysate', 'Lysate', 'LYSATE'], rows: 3 },
      { key: 'dna', spellings: ['DNA'], rows: 1 },
    ])
  })

  it('reads quantities in the column unit or converts them', () => {
    expect(readQuantity('250', 'uL')).toEqual({
      ok: true,
      value: 250,
      unit: 'uL',
      converted: false,
    })
    expect(readQuantity('0.25 mL', 'uL')).toMatchObject({
      ok: true,
      value: 250,
    })
    expect(readQuantity('2 g', 'uL')).toMatchObject({
      ok: false,
      reason: 'wrong-unit',
    })
    expect(readQuantity('lots', 'uL')).toMatchObject({
      ok: false,
      reason: 'not-a-number',
    })
  })

  it('works out which way round dates are written', () => {
    expect(dateOrder(['03/04/2019', '25/12/2020'])).toBe('day-first')
    expect(dateOrder(['12/25/2020'])).toBe('month-first')
    expect(dateOrder(['03/04/2019'])).toBe('ambiguous')
    expect(dateOrder(['25/12/2020', '12/25/2020'])).toBe('mixed')
    expect(readDate('03/04/2019', 'day-first')).toBe('2019-04-03')
    expect(readDate('2019-04-03', 'month-first')).toBe('2019-04-03')
    expect(readDate('31/02/2019', 'day-first')).toBeNull()
    expect(readDate('1/2/99', 'day-first')).toBe('1999-02-01')
  })

  it('splits a place written in one cell', () => {
    expect(splitPlace('Freezer A › R2 › Box 5 › A2')).toEqual([
      'Freezer A',
      'R2',
      'Box 5',
      'A2',
    ])
    expect(splitPlace('-80 / Rack 2 / Box 5')).toEqual([
      '-80',
      'Rack 2',
      'Box 5',
    ])
  })
})

describe('checking a whole move', () => {
  const samples = fileFrom('s', 'samples_export_2026.csv', SAMPLES)
  const people = fileFrom('p', 'users.csv', PEOPLE)

  const types: [string, ValueChoice][] = [
    ['lysate', { kind: 'existing', id: 't1', label: 'Lysate' }],
    ['Cell pellet', { kind: 'new', label: 'Cell pellet' }],
    ['DNA', { kind: 'existing', id: 't2', label: 'Genomic DNA' }],
  ]

  const choices = new Map([
    ...types.map(([v, c]) => [choiceKey('type', v), c] as const),
    [
      choiceKey('role', 'PI'),
      { kind: 'existing', id: 'owner', label: 'Owner' },
    ] as const,
    [
      choiceKey('role', 'Postdoc'),
      { kind: 'existing', id: 'scientist', label: 'Scientist' },
    ] as const,
  ])

  it('saves people first and a parent before the sample made from it', () => {
    const check = checkMove([samples, people], {
      choices,
      fixes: new Map(),
      alreadyIn: new Set(),
    })

    const order = check.items.map((i) => i.oldId ?? i.name)

    expect(order.slice(0, 2)).toEqual(['Jane Smith', 'Mo Okafor'])
    expect(order.indexOf('LG-00012')).toBeLessThan(order.indexOf('LG-00013'))
    const lysate = check.items.find((i) => i.oldId === 'LG-00013')

    expect(lysate).toMatchObject({
      name: 'HEK293 p12 lysate',
      quantity: { value: 250, unit: 'uL' },
      storagePlace: ['Freezer A (-80)', 'R2', 'Box 5', 'A2'],
      madeFrom: { kind: 'moved', key: 's:lg 00012' },
      firstMadeBy: { kind: 'moved', key: 'p:#1' },
      firstMadeOn: '2019-04-03',
    })
    // An email in the owner column finds the person by their email.
    expect(
      check.items.find((i) => i.oldId === 'LG-00012')?.firstMadeBy,
    ).toEqual({ kind: 'moved', key: 'p:#1' })
  })

  it('groups problems per file with the rows they cover, and saves nothing that needs you', () => {
    const check = checkMove([samples, people], {
      choices,
      fixes: new Map(),
      alreadyIn: new Set(),
    })

    const codes = Object.fromEntries(
      check.problems.map((p) => [p.code, p.rows]),
    )

    expect(codes).toMatchObject({
      'no-name': [4],
      'parent-missing': [4],
      'place-taken': [5],
      'quantity-unreadable': [5],
    })
    expect(check.items.map((i) => i.oldId)).not.toContain('LG-00016')
    expect(check.needYou).toBe(2)
  })

  it('applies one fix to every row with a problem', () => {
    const fixes = new Map([
      [fixKey('s', 'no-name'), 'use-old-id-as-name' as const],
      [fixKey('s', 'parent-missing'), 'keep-parent-as-note' as const],
      [fixKey('s', 'place-taken'), 'leave-out-rows' as const],
      [fixKey('s', 'quantity-unreadable'), 'leave-out-rows' as const],
    ])

    const check = checkMove([samples, people], {
      choices,
      fixes,
      alreadyIn: new Set(),
    })

    const nameless = check.items.find((i) => i.oldId === 'LG-00016')

    expect(nameless).toMatchObject({
      name: 'LG-00016',
      madeFrom: { kind: 'note', text: 'LG-09999' },
    })
    expect(check.needYou).toBe(0)
    expect(check.leftOut).toBe(1)
  })

  it('skips what an earlier run already brought in, so a re-run makes no duplicates', () => {
    const check = checkMove([samples], {
      choices,
      fixes: new Map(),
      alreadyIn: new Set(['samples:lg 00012', 'samples:lg 00013']),
    })

    expect(check.alreadyIn).toBe(2)
    expect(check.items.map((i) => i.oldId)).not.toContain('LG-00012')
  })

  it('asks which way round dates are when every date could be either', () => {
    const file = fileFrom(
      'd',
      'samples.csv',
      'Name,Date Created\nA,03/04/2019\nB,05/06/2019',
    )

    const check = checkMove([file], {
      choices: new Map(),
      fixes: new Map(),
      alreadyIn: new Set(),
    })

    expect(check.problems.map((p) => p.code)).toEqual(['dates-ambiguous'])
    expect(check.items).toEqual([])

    const chosen = checkMove([{ ...file, dateOrder: 'day-first' }], {
      choices: new Map(),
      fixes: new Map(),
      alreadyIn: new Set(),
    })

    expect(chosen.items.map((i) => i.firstMadeOn)).toEqual([
      '2019-04-03',
      '2019-06-05',
    ])
  })

  it('reports a value nobody matched yet', () => {
    const check = checkMove([samples], {
      choices: new Map(),
      fixes: new Map(),
      alreadyIn: new Set(),
    })

    expect(
      check.problems.find((p) => p.code === 'value-unmatched')?.examples,
    ).toContain('lysate')
    expect(valuesToMatch([samples]).get('type')).toHaveLength(5)
  })

  it('reports an old ID used twice in one file', () => {
    const file = fileFrom('x', 'samples.csv', 'ID,Name\nA1,one\nA1,two')

    const check = checkMove([file], {
      choices: new Map(),
      fixes: new Map(),
      alreadyIn: new Set(),
    })

    expect(check.problems).toMatchObject([
      { code: 'duplicate-old-id', rows: [2] },
    ])
    expect(check.items.map((i) => i.name)).toEqual(['one'])
  })
})
