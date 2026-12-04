import type { AssayWell } from './plate-assay'
import { FORMAT_DIMENSIONS, rowLabel } from './plate-map'
import type { PlateFormat } from './plate-map'

export interface StandardsSpec {
  top: number
  unit: string

  fold: number

  points: number

  replicates: number
}

export interface FillOptions {
  format: PlateFormat

  samples: readonly string[]

  replicates: number
  direction: 'across' | 'down'

  dilution: number
  standards: StandardsSpec | null

  blanks: number
}

export interface FillResult {
  wells: AssayWell[]

  text: string

  placed: number

  left: string[]
}

export const LAYOUT_HEADER = 'well,role,sample,concentration,unit,dilution'

const code = (row: number, col: number) => `${rowLabel(row)}${col + 1}`

function concentration(top: number, fold: number, index: number): number {
  return Number((top / fold ** index).toPrecision(6))
}

export function fillPlate(options: FillOptions): FillResult {
  const { rows, cols } = FORMAT_DIMENSIONS[options.format]
  const taken = new Set<string>()
  const wells: AssayWell[] = []
  const std = options.standards
  const replicates = Math.max(1, Math.floor(options.replicates))

  if (std) {
    const columns = Math.max(1, Math.min(Math.floor(std.replicates), cols))
    const points = Math.max(1, Math.min(Math.floor(std.points), rows))

    for (let point = 0; point < points; point++)
      for (let col = 0; col < columns; col++) {
        const wellCode = code(point, col)

        taken.add(wellCode)
        wells.push({
          wellCode,
          role: 'standard',
          concentration: concentration(std.top, std.fold, point),
          concentrationUnit: std.unit.trim() || null,
        })
      }
  }

  const blankColumns = std
    ? Math.max(1, Math.min(Math.floor(std.replicates), cols))
    : 1

  let blankRow = std ? Math.min(Math.floor(std.points), rows) : 0
  let placedBlanks = 0

  while (placedBlanks < options.blanks && blankRow < rows) {
    for (
      let col = 0;
      col < blankColumns && placedBlanks < options.blanks;
      col++
    ) {
      const wellCode = code(blankRow, col)

      taken.add(wellCode)
      wells.push({ wellCode, role: 'blank' })
      placedBlanks++
    }

    blankRow++
  }

  const free: string[] = []

  if (options.direction === 'across') {
    for (let row = 0; row < rows; row++)
      for (let col = 0; col < cols; col++)
        if (!taken.has(code(row, col))) free.push(code(row, col))
  } else {
    for (let col = 0; col < cols; col++)
      for (let row = 0; row < rows; row++)
        if (!taken.has(code(row, col))) free.push(code(row, col))
  }

  let next = 0
  let placed = 0
  const left: string[] = []

  for (const sample of options.samples) {
    if (next + replicates > free.length) {
      left.push(sample)
      continue
    }

    for (let r = 0; r < replicates; r++) {
      const well: AssayWell = {
        wellCode: free[next + r],
        role: 'sample',
        sampleLabel: sample,
      }

      if (options.dilution > 1) well.dilution = options.dilution
      wells.push(well)
    }

    next += replicates
    placed++
  }

  const lines = wells.map((well) =>
    [
      well.wellCode,
      well.role,
      well.sampleLabel ?? '',
      well.role === 'standard' ? String(well.concentration ?? '') : '',
      well.role === 'standard' ? (well.concentrationUnit ?? '') : '',
      well.dilution ? String(well.dilution) : '',
    ].join(','),
  )

  return { wells, text: [LAYOUT_HEADER, ...lines].join('\n'), placed, left }
}
