import { z } from 'zod'

export const REACTION_ROLES = [
  'reactant',
  'reagent',
  'solvent',
  'product',
] as const

export type ReactionRole = (typeof REACTION_ROLES)[number]

export interface ReactionRow {
  id: string
  role: ReactionRole
  name: string

  formula?: string

  mw?: number | null

  structureCode?: string

  equiv?: number | null

  massMg?: number | null
  volumeMl?: number | null

  density?: number | null

  concentration?: number | null
  note?: string
}

export interface ReactionPayload {
  title?: string
  caption?: string

  drawing: string

  smiles?: string
  rows: ReactionRow[]

  limitingId?: string | null
}

export interface StructurePayload {
  title?: string
  caption?: string

  molfile: string
  name?: string

  formula?: string
  smiles?: string
  mw?: number | null
}

export const EMPTY_STRUCTURE_PAYLOAD: StructurePayload = { molfile: '' }
export const EMPTY_REACTION_PAYLOAD: ReactionPayload = { drawing: '', rows: [] }

export interface ChemistryIssue {
  field: string
  message: string
}

const MAX_DRAWING_CHARS = 400_000
export const MAX_REACTION_ROWS = 60

type PayloadValue =
  string | number | boolean | null | PayloadValue[] | PayloadObject

type PayloadObject = { [key: string]: PayloadValue | undefined }

const namedValues = z.record(z.string(), z.unknown())

const storedObject = z.custom<PayloadObject>((value) => isObject(value))

function isObject(value: unknown): value is PayloadObject {
  return namedValues.safeParse(value).success
}

const text = z.string()

const amount = z.number().nullish()

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A block payload is stored JSON of no shape the caller can assume; this validator is the boundary that decides whether it is a structure payload.
export function structureIssues(payload: unknown): ChemistryIssue[] {
  if (!isObject(payload))
    return [{ field: '', message: 'payload must be an object' }]
  const issues: ChemistryIssue[] = []

  if (!text.max(MAX_DRAWING_CHARS).safeParse(payload.molfile).success) {
    issues.push({
      field: 'molfile',
      message: 'molfile must be text of a reasonable size',
    })
  }

  for (const field of ['title', 'caption', 'name', 'formula', 'smiles']) {
    if (
      payload[field] !== undefined &&
      !text.safeParse(payload[field]).success
    ) {
      issues.push({ field, message: `${field} must be a string when present` })
    }
  }

  if (!amount.safeParse(payload.mw).success) {
    issues.push({ field: 'mw', message: 'mw must be a number when present' })
  }

  return issues
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- A block payload is stored JSON of no shape the caller can assume; this validator is the boundary that decides whether it is a reaction payload.
export function reactionIssues(payload: unknown): ChemistryIssue[] {
  if (!isObject(payload))
    return [{ field: '', message: 'payload must be an object' }]
  const issues: ChemistryIssue[] = []

  if (!text.max(MAX_DRAWING_CHARS).safeParse(payload.drawing).success) {
    issues.push({
      field: 'drawing',
      message: 'drawing must be text of a reasonable size',
    })
  }

  for (const field of ['title', 'caption', 'smiles']) {
    if (
      payload[field] !== undefined &&
      !text.safeParse(payload[field]).success
    ) {
      issues.push({ field, message: `${field} must be a string when present` })
    }
  }

  const rows = z.array(z.json()).safeParse(payload.rows)

  if (!rows.success || rows.data.length > MAX_REACTION_ROWS) {
    issues.push({
      field: 'rows',
      message: `rows must be a list of up to ${MAX_REACTION_ROWS} rows`,
    })

    return issues
  }

  const seen = new Set<string>()

  for (const [index, row] of rows.data.entries()) {
    const at = `rows[${index}]`
    const rowFields = storedObject.safeParse(row)

    if (!rowFields.success) {
      issues.push({ field: at, message: 'each row must be an object' })

      continue
    }

    const entry = rowFields.data
    const id = text.safeParse(entry.id)

    if (!id.success || id.data === '' || seen.has(id.data)) {
      issues.push({ field: `${at}.id`, message: 'each row needs its own id' })
    } else {
      seen.add(id.data)
    }

    if (!REACTION_ROLES.some((role) => role === entry.role)) {
      issues.push({
        field: `${at}.role`,
        message: `role must be one of ${REACTION_ROLES.join(', ')}`,
      })
    }

    const name = text.max(200).safeParse(entry.name)

    if (!name.success) {
      issues.push({
        field: `${at}.name`,
        message: 'name must be text up to 200 characters',
      })
    }

    for (const field of [
      'mw',
      'equiv',
      'massMg',
      'volumeMl',
      'density',
      'concentration',
    ]) {
      if (!amount.safeParse(entry[field]).success) {
        issues.push({
          field: `${at}.${field}`,
          message: `${field} must be a number`,
        })
      }
    }

    for (const field of ['formula', 'structureCode', 'note']) {
      if (entry[field] !== undefined && !text.safeParse(entry[field]).success) {
        issues.push({
          field: `${at}.${field}`,
          message: `${field} must be a string`,
        })
      }
    }
  }

  const limitingId = text.safeParse(payload.limitingId)

  if (
    payload.limitingId !== undefined &&
    payload.limitingId !== null &&
    !(limitingId.success && seen.has(limitingId.data))
  ) {
    issues.push({
      field: 'limitingId',
      message: 'limitingId must be the id of one of the rows',
    })
  }

  return issues
}

export interface ComputedRow {
  mmol: number | null
  massMg: number | null
  volumeMl: number | null
  equiv: number | null

  theoreticalMg: number | null

  yieldPercent: number | null
}

const positive = (v: number | null | undefined): v is number => {
  const parsed = z.number().safeParse(v)

  return parsed.success && parsed.data > 0
}

export function limitingRow(payload: ReactionPayload): ReactionRow | null {
  const reactants = payload.rows.filter((r) => r.role === 'reactant')

  return (
    reactants.find((r) => r.id === payload.limitingId) ??
    reactants.find((r) => ownMmol(r) !== null) ??
    reactants.at(0) ??
    null
  )
}

function ownMmol(row: ReactionRow): number | null {
  if (!positive(row.mw)) return null

  if (positive(row.massMg)) return row.massMg / row.mw

  if (positive(row.volumeMl) && positive(row.density)) {
    return (row.volumeMl * row.density * 1000) / row.mw
  }

  if (positive(row.volumeMl) && positive(row.concentration)) {
    return row.volumeMl * row.concentration
  }

  return null
}

export function computeReactionTable(
  payload: ReactionPayload,
): Map<string, ComputedRow> {
  const out = new Map<string, ComputedRow>()
  const limiting = limitingRow(payload)
  const limitingMmol = limiting ? ownMmol(limiting) : null

  for (const row of payload.rows) {
    const computed: ComputedRow = {
      mmol: null,
      massMg: null,
      volumeMl: null,
      equiv: null,
      theoreticalMg: null,
      yieldPercent: null,
    }

    const mw = positive(row.mw) ? row.mw : null

    if (row.role === 'product') {
      const coefficient = positive(row.equiv) ? row.equiv : 1

      if (limitingMmol !== null) {
        computed.mmol = limitingMmol * coefficient
        computed.equiv = coefficient

        if (mw !== null) computed.theoreticalMg = computed.mmol * mw
      }

      computed.massMg = positive(row.massMg) ? row.massMg : null

      if (computed.massMg !== null && mw !== null) {
        const isolatedMmol = computed.massMg / mw
        computed.yieldPercent =
          computed.mmol !== null && computed.mmol > 0
            ? (isolatedMmol / computed.mmol) * 100
            : null
      }
    } else if (row.role === 'solvent') {
      computed.volumeMl = positive(row.volumeMl) ? row.volumeMl : null
      computed.massMg = positive(row.massMg) ? row.massMg : null
    } else if (row.id === limiting?.id) {
      computed.equiv = 1
      computed.mmol = limitingMmol
      computed.massMg = positive(row.massMg)
        ? row.massMg
        : limitingMmol !== null && mw !== null
          ? limitingMmol * mw
          : null
      computed.volumeMl = volumeFor(row, computed.mmol, computed.massMg)
    } else {
      let mmol: number | null = null

      if (positive(row.equiv) && limitingMmol !== null) {
        mmol = row.equiv * limitingMmol
      } else {
        mmol = ownMmol(row)

        if (mmol !== null && limitingMmol !== null) {
          computed.equiv = mmol / limitingMmol
        }
      }

      computed.mmol = mmol

      if (positive(row.equiv)) computed.equiv = row.equiv
      computed.massMg = positive(row.massMg)
        ? row.massMg
        : mmol !== null && mw !== null
          ? mmol * mw
          : null
      computed.volumeMl = volumeFor(row, mmol, computed.massMg)
    }

    out.set(row.id, computed)
  }

  return out
}

function volumeFor(
  row: ReactionRow,
  mmol: number | null,
  massMg: number | null,
): number | null {
  if (positive(row.volumeMl)) return row.volumeMl

  if (mmol !== null && positive(row.concentration))
    return mmol / row.concentration

  if (massMg !== null && positive(row.density))
    return massMg / 1000 / row.density

  return null
}

export type AmountField =
  'mw' | 'equiv' | 'massMg' | 'volumeMl' | 'density' | 'concentration'

export function amountPatch(
  row: ReactionRow,
  field: AmountField,
  value: number | null,
): Partial<ReactionRow> {
  const patch: Partial<ReactionRow> = { [field]: value }
  const follows = row.role === 'reactant' || row.role === 'reagent'

  if (follows && value !== null) {
    if (field === 'equiv') {
      patch.massMg = null
      patch.volumeMl = null
    } else if (field === 'massMg' || field === 'volumeMl') {
      patch.equiv = null
    }
  }

  return patch
}

export interface DrawnComponent {
  role: Exclude<ReactionRole, 'solvent'>
  structureCode: string
  formula: string
  mw: number | null
}

let counter = 0

export function newRowId(): string {
  counter += 1

  return `r${Date.now().toString(36)}${counter.toString(36)}`
}

export function syncRowsWithDrawing(
  rows: readonly ReactionRow[],
  drawn: readonly DrawnComponent[],
): ReactionRow[] {
  const byCode = new Map<string, ReactionRow[]>()

  for (const row of rows) {
    if (!row.structureCode) continue
    byCode.set(row.structureCode, [
      ...(byCode.get(row.structureCode) ?? []),
      row,
    ])
  }

  const used = new Set<string>()

  const fromDrawing: ReactionRow[] = drawn.map((component) => {
    const existing = (byCode.get(component.structureCode) ?? []).find(
      (row) => !used.has(row.id),
    )

    if (existing) {
      used.add(existing.id)

      return {
        ...existing,
        role: component.role,
        formula: component.formula,
        mw: component.mw,
      }
    }

    return {
      id: newRowId(),
      role: component.role,
      name: '',
      formula: component.formula,
      mw: component.mw,
      structureCode: component.structureCode,
    }
  })

  const byHand = rows.filter((row) => !row.structureCode)
  const order = (role: ReactionRole) => REACTION_ROLES.indexOf(role)

  return [...fromDrawing, ...byHand].sort(
    (a, b) => order(a.role) - order(b.role),
  )
}

export function formatAmount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value))
    return '—'
  const abs = Math.abs(value)
  const digits = abs >= 1000 ? 0 : abs >= 100 ? 1 : abs >= 10 ? 2 : 3

  return Number(value.toFixed(digits)).toLocaleString('en-GB', {
    maximumFractionDigits: digits,
  })
}
