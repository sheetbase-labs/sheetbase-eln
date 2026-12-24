/**
 * Exports from an imaginary old system, written the way real ones are: types
 * spelled three ways, volumes in different units, rows with no name, a parent
 * that is in no file, two tubes in one box position, dates day first.
 */

export const USERS_CSV = [
  'Name,Email,Role',
  'Jane Smith,j.smith@move-in.test,Scientist',
  'Old Postdoc,old.postdoc@move-in.test,Scientist',
].join('\n')

export const PROJECTS_CSV = [
  'Project,Description',
  'HEK expression,Expression of the old lab’s constructs',
  'Plasmid library,Cloning stocks',
].join('\n')

const TYPES = ['lysate', 'Lysate', 'LYSATE', 'DNA', 'dna', 'Cell pellet']
const VOLUMES = ['250 ul', '0.25 mL', '250', '100 ul', '1 mL']

const OWNERS = [
  'Jane Smith',
  'j.smith@move-in.test',
  'old.postdoc@move-in.test',
]

export interface SamplesFile {
  csv: string
  rows: number
  /** Rows the checker must hold back until the person decides. */
  noName: number
  parentMissing: number
  placeTaken: number
}

const HEADER =
  'Sample ID,Sample Name,Type,Volume (uL),Freezer,Rack,Box,Position,Owner,Date Created,Parent ID,Project,Notes,Barcode2'

/** Boxes hold 81 places (9 x 9): positions run A1 to I9, then a new box. */
function place(n: number): string {
  const box = Math.floor(n / 81) + 1
  const at = n % 81
  const letter = 'ABCDEFGHI'.charAt(Math.floor(at / 9))

  return `Freezer A (-80),R${(box % 4) + 1},Box ${box},${letter}${(at % 9) + 1}`
}

/**
 * `count` good samples, then the mess a real export has: three with no name,
 * two made from a tube that is in no file, two put in a place already taken.
 */
export function samplesCsv(count: number, tag = 'LG'): SamplesFile {
  const lines = [HEADER]

  for (let i = 0; i < count; i++) {
    const id = `${tag}-${String(i + 1).padStart(5, '0')}`

    const parent =
      i > 0 && i % 5 === 0 ? `${tag}-${String(i).padStart(5, '0')}` : ''

    const type = TYPES[i % TYPES.length]
    const day = String((i % 28) + 1).padStart(2, '0')

    lines.push(
      [
        id,
        `HEK293 p${(i % 20) + 1} ${type.toLowerCase()} ${i}`,
        type,
        VOLUMES[i % VOLUMES.length],
        place(i),
        OWNERS[i % OWNERS.length],
        `${day}/03/2019`,
        parent,
        'HEK expression',
        'spun 10 min',
        '',
      ].join(','),
    )
  }

  const extra = (n: number, name: string, parent: string, at: number) =>
    [
      `${tag}-X${n}`,
      name,
      'lysate',
      '100 ul',
      place(count + at),
      'Jane Smith',
      '05/04/2019',
      parent,
      'HEK expression',
      '',
      '',
    ].join(',')

  for (let n = 1; n <= 3; n++) lines.push(extra(n, '', '', n))

  for (let n = 4; n <= 5; n++)
    lines.push(extra(n, `Orphan ${n}`, `${tag}-NOPE${n}`, n))

  // Two tubes in the place the first extra row has.
  lines.push(extra(6, 'Twin A', '', 6))
  lines.push(extra(7, 'Twin B', '', 6))

  return {
    csv: lines.join('\n'),
    rows: count + 7,
    noName: 3,
    parentMissing: 2,
    placeTaken: 1,
  }
}
