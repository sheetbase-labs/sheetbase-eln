import { KIND_TARGETS } from './kinds'
import type { MoveKind, MoveTarget } from './kinds'

/**
 * The header each target is given in a template. The guesser recognises every
 * one of these (the template test checks), so a filled-in template needs no
 * matching of columns.
 */
const HEADERS: Readonly<Record<Exclude<MoveTarget, 'skip'>, string>> = {
  name: 'Name',
  oldId: 'Old ID',
  email: 'Email',
  role: 'Role',
  description: 'Description',
  storagePlace: 'Storage place',
  storageKind: 'Storage type',
  temperature: 'Temperature',
  project: 'Project',
  type: 'Type',
  quantity: 'Quantity',
  barcode: 'Barcode',
  madeFrom: 'Made from',
  firstMadeOn: 'Date created',
  firstMadeBy: 'Made by',
  notes: 'Notes',
}

/** One example row, so the shape of each column is clear. */
const EXAMPLES: Readonly<Record<Exclude<MoveTarget, 'skip'>, string>> = {
  name: 'Example name',
  oldId: 'EX-0001',
  email: 'jane.smith@example.org',
  role: 'Scientist',
  description: 'A short description',
  storagePlace: 'Freezer A (-80) › Rack 1 › Box 1 › A1',
  storageKind: 'Freezer',
  temperature: '-80',
  project: 'Example project',
  type: 'Lysate',
  quantity: '250 ul',
  barcode: '1234567890',
  madeFrom: '',
  firstMadeOn: '2024-03-15',
  firstMadeBy: 'Jane Smith',
  notes: 'Anything worth keeping',
}

const NAME_EXAMPLES: Readonly<Partial<Record<MoveKind, string>>> = {
  people: 'Jane Smith',
  projects: 'Example project',
}

/** A quantity column names its unit in the header, so every value is a number. */
const QUANTITY: Readonly<Partial<Record<MoveKind, [string, string]>>> = {
  samples: ['Volume (uL)', '250'],
  materials: ['Quantity (mL)', '25'],
}

const quote = (cell: string) =>
  /[",\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell

function exampleFor(kind: MoveKind, target: Exclude<MoveTarget, 'skip'>) {
  if (target === 'name') return NAME_EXAMPLES[kind] ?? EXAMPLES.name

  if (target === 'quantity') return QUANTITY[kind]?.[1] ?? EXAMPLES.quantity

  return EXAMPLES[target]
}

/** The columns of a kind's template, from the same list the importer reads. */
export function templateColumns(kind: MoveKind) {
  return KIND_TARGETS[kind].flatMap((target) =>
    target === 'skip'
      ? []
      : [
          {
            target,
            header:
              target === 'quantity'
                ? (QUANTITY[kind]?.[0] ?? HEADERS.quantity)
                : HEADERS[target],
            example: exampleFor(kind, target),
          },
        ],
  )
}

/** A CSV with the right headers and one example row, for a lab with no export. */
export function templateCsv(kind: MoveKind): string {
  const columns = templateColumns(kind)

  return [
    columns.map((c) => quote(c.header)).join(','),
    columns.map((c) => quote(c.example)).join(','),
  ].join('\n')
}

export const templateFileName = (kind: MoveKind) => `${kind}-template.csv`
