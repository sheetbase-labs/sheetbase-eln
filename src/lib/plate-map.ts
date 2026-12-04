import { z } from 'zod'

export const PLATE_MAP_SPEC_VERSION = 1 as const

export const PLATE_FORMATS = [
  '6_well',
  '12_well',
  '24_well',
  '48_well',
  '96_well',
  '384_well',
  '1536_well',
] as const

export type PlateFormat = (typeof PLATE_FORMATS)[number]

export const FORMAT_DIMENSIONS: Record<
  PlateFormat,
  { rows: number; cols: number }
> = {
  '6_well': { rows: 2, cols: 3 },
  '12_well': { rows: 3, cols: 4 },
  '24_well': { rows: 4, cols: 6 },
  '48_well': { rows: 6, cols: 8 },
  '96_well': { rows: 8, cols: 12 },
  '384_well': { rows: 16, cols: 24 },
  '1536_well': { rows: 32, cols: 48 },
}

export function plateWellCount(format: PlateFormat): number {
  const { rows, cols } = FORMAT_DIMENSIONS[format]

  return rows * cols
}

export function plateFormatFor(rows: number, cols: number): PlateFormat | null {
  return (
    PLATE_FORMATS.find(
      (f) =>
        FORMAT_DIMENSIONS[f].rows === rows &&
        FORMAT_DIMENSIONS[f].cols === cols,
    ) ?? null
  )
}

export const ASSIGNMENT_ROLES = [
  'sample',
  'positive_control',
  'negative_control',
  'blank',
  'standard',
  'empty',
] as const

export type AssignmentRole = (typeof ASSIGNMENT_ROLES)[number]

export interface RoleStyle {
  label: string

  cellClass: string

  badgeClass: string
}

export const ROLE_STYLES: Record<AssignmentRole, RoleStyle> = {
  sample: {
    label: 'Sample',
    cellClass: 'bg-primary',
    badgeClass: 'bg-selection text-info',
  },
  positive_control: {
    label: 'Positive control',
    cellClass: 'bg-success',
    badgeClass: 'bg-success-wash text-success-text',
  },
  negative_control: {
    label: 'Negative control',
    cellClass: 'bg-warning',
    badgeClass: 'bg-warning-wash text-warning-text',
  },
  blank: {
    label: 'Blank',
    cellClass: 'bg-muted',
    badgeClass: 'bg-muted text-muted-foreground',
  },
  standard: {
    label: 'Standard',
    cellClass: 'bg-info',
    badgeClass: 'bg-selection text-info',
  },
  empty: {
    label: 'Empty',
    cellClass: 'bg-muted-foreground/10',
    badgeClass: 'bg-muted text-muted-foreground',
  },
}

export interface SampleRef {
  recordId: string
  identifier: string
  title: string
  archived?: boolean
}

export interface Volume {
  value: number
  unit: string
}

export interface WellAssignment {
  wellCode: string

  row: number

  col: number
  role: AssignmentRole

  sampleRef?: SampleRef

  replicate?: number

  volume?: Volume

  notes?: string
}

export interface PlateValidationConfig {
  requiredRoles?: AssignmentRole[]

  volumeMin?: number

  volumeMax?: number

  volumeUnit?: string
}

export interface PlateMapSpec {
  specVersion: number
  format: PlateFormat
  rows: number
  cols: number
  wells: WellAssignment[]
  validation: PlateValidationConfig
}

export interface PlateMapBlockPayload {
  title?: string
  spec?: PlateMapSpec
  provenance?: string
}

export type PlateMapSpecError = {
  code:
    | 'invalid_shape'
    | 'missing_field'
    | 'invalid_value'
    | 'unsupported_format'
    | 'unsupported_spec_version'
    | 'unsupported_role'
    | 'invalid_well_code'
    | 'duplicate_well'
    | 'out_of_bounds'
    | 'invalid_sample_ref'
    | 'invalid_volume'
    | 'invalid_replicate'
    | 'missing_required_role'
    | 'duplicate_assignment'
  field?: string
  message: string
}

export function rowLabel(row: number): string {
  let label = ''
  let n = row

  do {
    label = String.fromCharCode(65 + (n % 26)) + label
    n = Math.floor(n / 26) - 1
  } while (n >= 0)

  return label
}

export function rowIndex(label: string): number | null {
  if (!/^[A-Z]+$/.test(label)) return null
  let row = 0

  for (const ch of label) row = row * 26 + (ch.charCodeAt(0) - 64)

  return row - 1
}

export function wellCode(row: number, col: number): string {
  return `${rowLabel(row)}${col + 1}`
}

export function parseWellCode(
  code: string,
): { row: number; col: number } | null {
  const match = /^([A-Z]+)([1-9][0-9]*)$/.exec(code)

  if (!match) return null
  const row = rowIndex(match[1])

  if (row === null) return null

  return { row, col: parseInt(match[2], 10) - 1 }
}

export function isValidWellCode(
  code: string,
  rows: number,
  cols: number,
): boolean {
  const parsed = parseWellCode(code)

  if (!parsed) return false

  return (
    parsed.row >= 0 && parsed.row < rows && parsed.col >= 0 && parsed.col < cols
  )
}

const objectInput = z.custom<object>(
  // oxlint-disable-next-line anti-slop/no-runtime-typeof -- Plate validation accepts native objects without enumerating properties or reading getters; permission errors also historically accept arrays, but not functions.
  (value) => typeof value === 'object' && value !== null,
)

const nonArrayObjectInput = objectInput.refine((value) => !Array.isArray(value))
const arrayInput = z.custom<unknown[]>(Array.isArray)
const stringInput = z.string()

const nonEmptyStringInput = stringInput.refine(
  (value) => value.trim().length > 0,
)

const numberInput = z.union([
  z.number(),
  z.nan(),
  z.literal(Infinity),
  z.literal(-Infinity),
])

const positiveIntegerInput = z.number().refine(Number.isInteger).positive()
const positiveFiniteInput = z.number().positive()
const formatInput = z.enum(PLATE_FORMATS)
const roleInput = z.enum(ASSIGNMENT_ROLES)

function isInput<Schema extends z.ZodType, Value>(
  schema: Schema,
  value: Value,
): value is Value & z.infer<Schema> {
  return schema.safeParse(value).success
}

const specInput = z.custom<{
  specVersion?: unknown
  format?: unknown
  rows?: unknown
  cols?: unknown
  wells?: unknown
  validation?: unknown
}>((value) => isInput(nonArrayObjectInput, value))

const wellInput = z.custom<{
  wellCode?: unknown
  row?: unknown
  col?: unknown
  role?: unknown
  sampleRef?: unknown
  replicate?: unknown
  volume?: unknown
  notes?: unknown
}>((value) => isInput(nonArrayObjectInput, value))

const sampleRefInput = z.custom<{
  recordId?: unknown
  identifier?: unknown
  title?: unknown
}>((value) => isInput(nonArrayObjectInput, value))

const volumeInput = z.custom<{ value?: unknown; unit?: unknown }>((value) =>
  isInput(nonArrayObjectInput, value),
)

const validationInput = z.custom<{
  requiredRoles?: unknown
  volumeMin?: unknown
  volumeMax?: unknown
}>((value) => isInput(nonArrayObjectInput, value))

const payloadInput = z.custom<{
  title?: unknown
  spec?: unknown
  provenance?: unknown
}>((value) => isInput(nonArrayObjectInput, value))

const errorInput = z.custom<{
  status?: unknown
  statusCode?: unknown
  message?: unknown
}>((value) => isInput(objectInput, value))

function isNonEmptyString<Value>(v: Value): v is Value & string {
  return isInput(nonEmptyStringInput, v)
}

function isPositiveInteger<Value>(v: Value): v is Value & number {
  return isInput(positiveIntegerInput, v)
}

function isPositiveFinite<Value>(v: Value): v is Value & number {
  return isInput(positiveFiniteInput, v)
}

function isString<Value>(v: Value): v is Value & string {
  return isInput(stringInput, v)
}

function isNumber<Value>(v: Value): v is Value & number {
  return isInput(numberInput, v)
}

export function validatePlateMapSpec<Value>(spec: Value): PlateMapSpecError[] {
  const errors: PlateMapSpecError[] = []

  if (!isInput(specInput, spec)) {
    return [{ code: 'invalid_shape', message: 'spec must be an object' }]
  }

  const specVersion = spec.specVersion

  if (specVersion !== PLATE_MAP_SPEC_VERSION) {
    errors.push({
      code: 'unsupported_spec_version',
      field: 'spec.specVersion',
      message: `specVersion must be ${PLATE_MAP_SPEC_VERSION}`,
    })
  }

  const format = spec.format

  if (!isInput(formatInput, format)) {
    errors.push({
      code: 'unsupported_format',
      field: 'spec.format',
      message: `format must be one of: ${PLATE_FORMATS.join(', ')}`,
    })

    return errors
  }

  const expectedDims = FORMAT_DIMENSIONS[format]

  const rows = spec.rows

  if (
    !isNumber(rows) ||
    !Number.isInteger(rows) ||
    rows !== expectedDims.rows
  ) {
    errors.push({
      code: 'invalid_value',
      field: 'spec.rows',
      message: `rows must be ${expectedDims.rows} for format ${format}`,
    })
  }

  const cols = spec.cols

  if (
    !isNumber(cols) ||
    !Number.isInteger(cols) ||
    cols !== expectedDims.cols
  ) {
    errors.push({
      code: 'invalid_value',
      field: 'spec.cols',
      message: `cols must be ${expectedDims.cols} for format ${format}`,
    })
  }

  if (errors.some((e) => e.field === 'spec.rows' || e.field === 'spec.cols')) {
    return errors
  }

  const actualRows = expectedDims.rows
  const actualCols = expectedDims.cols

  const wells = spec.wells

  if (!isInput(arrayInput, wells)) {
    errors.push({
      code: 'missing_field',
      field: 'spec.wells',
      message: 'wells is required and must be an array',
    })

    return errors
  }

  if (wells.length > actualRows * actualCols) {
    errors.push({
      code: 'invalid_value',
      field: 'spec.wells',
      message: `wells array length (${wells.length}) exceeds plate capacity (${actualRows * actualCols})`,
    })
  }

  const validation = spec.validation

  if (!isInput(validationInput, validation)) {
    errors.push({
      code: 'missing_field',
      field: 'spec.validation',
      message: 'validation is required and must be an object',
    })
  }

  const seenWellCodes = new Map<string, number>()
  const assignmentMap = new Map<string, number[]>()

  wells.forEach((well, i) => {
    const prefix = `spec.wells[${i}]`

    if (!isInput(wellInput, well)) {
      errors.push({
        code: 'invalid_shape',
        field: prefix,
        message: 'well must be an object',
      })

      return
    }

    const code = well.wellCode

    if (!isString(code)) {
      errors.push({
        code: 'missing_field',
        field: `${prefix}.wellCode`,
        message: 'wellCode is required and must be a string',
      })
    } else if (!isValidWellCode(code, actualRows, actualCols)) {
      errors.push({
        code: 'invalid_well_code',
        field: `${prefix}.wellCode`,
        message: `wellCode "${code}" is invalid or out of bounds for ${actualRows}×${actualCols} plate`,
      })
    }

    const r = well.row

    if (!isNumber(r) || !Number.isInteger(r) || r < 0 || r >= actualRows) {
      errors.push({
        code: 'out_of_bounds',
        field: `${prefix}.row`,
        message: `row must be an integer in [0, ${actualRows - 1}]`,
      })
    }

    const c = well.col

    if (!isNumber(c) || !Number.isInteger(c) || c < 0 || c >= actualCols) {
      errors.push({
        code: 'out_of_bounds',
        field: `${prefix}.col`,
        message: `col must be an integer in [0, ${actualCols - 1}]`,
      })
    }

    if (
      isString(code) &&
      isNumber(r) &&
      Number.isInteger(r) &&
      r >= 0 &&
      r < actualRows &&
      isNumber(c) &&
      Number.isInteger(c) &&
      c >= 0 &&
      c < actualCols
    ) {
      const expected = wellCode(r, c)

      if (code !== expected) {
        errors.push({
          code: 'invalid_well_code',
          field: `${prefix}.wellCode`,
          message: `wellCode "${code}" does not match row ${r}, col ${c} (expected "${expected}")`,
        })
      }
    }

    if (isString(code)) {
      if (seenWellCodes.has(code)) {
        errors.push({
          code: 'duplicate_well',
          field: `${prefix}.wellCode`,
          message: `duplicate wellCode "${code}" (also at index ${seenWellCodes.get(code)})`,
        })
      } else {
        seenWellCodes.set(code, i)
      }
    }

    const role = well.role

    if (!isInput(roleInput, role)) {
      errors.push({
        code: 'unsupported_role',
        field: `${prefix}.role`,
        message: `role must be one of: ${ASSIGNMENT_ROLES.join(', ')}`,
      })
    }

    const sampleRef = well.sampleRef

    if (sampleRef !== undefined && sampleRef !== null) {
      if (!isInput(sampleRefInput, sampleRef)) {
        errors.push({
          code: 'invalid_sample_ref',
          field: `${prefix}.sampleRef`,
          message: 'sampleRef must be an object',
        })
      } else {
        const ref = sampleRef

        if (!isString(ref.recordId) || ref.recordId.length === 0) {
          errors.push({
            code: 'invalid_sample_ref',
            field: `${prefix}.sampleRef.recordId`,
            message:
              'sampleRef.recordId is required and must be a non-empty string',
          })
        }

        if (!isString(ref.identifier)) {
          errors.push({
            code: 'invalid_sample_ref',
            field: `${prefix}.sampleRef.identifier`,
            message: 'sampleRef.identifier is required and must be a string',
          })
        }

        if (!isString(ref.title)) {
          errors.push({
            code: 'invalid_sample_ref',
            field: `${prefix}.sampleRef.title`,
            message: 'sampleRef.title is required and must be a string',
          })
        }
      }
    }

    if (well.replicate !== undefined && well.replicate !== null) {
      if (!isPositiveInteger(well.replicate)) {
        errors.push({
          code: 'invalid_replicate',
          field: `${prefix}.replicate`,
          message: 'replicate must be a positive integer',
        })
      }
    }

    if (well.volume !== undefined && well.volume !== null) {
      const vol = well.volume

      if (!isInput(volumeInput, vol)) {
        errors.push({
          code: 'invalid_volume',
          field: `${prefix}.volume`,
          message: 'volume must be an object',
        })
      } else {
        if (!isPositiveFinite(vol.value)) {
          errors.push({
            code: 'invalid_volume',
            field: `${prefix}.volume.value`,
            message: 'volume.value must be a positive finite number',
          })
        }

        if (!isNonEmptyString(vol.unit)) {
          errors.push({
            code: 'invalid_volume',
            field: `${prefix}.volume.unit`,
            message: 'volume.unit is required and must be a non-empty string',
          })
        }
      }
    }

    if (well.notes !== undefined && well.notes !== null) {
      if (!isString(well.notes)) {
        errors.push({
          code: 'invalid_value',
          field: `${prefix}.notes`,
          message: 'notes must be a string',
        })
      }
    }

    if (
      isString(role) &&
      isInput(sampleRefInput, sampleRef) &&
      isString(sampleRef.recordId)
    ) {
      const ref = sampleRef
      const repKey = well.replicate ?? 0
      // eslint-disable-next-line @typescript-eslint/no-base-to-string, @typescript-eslint/restrict-template-expressions -- Malformed replicates still participate in ordered duplicate diagnostics using native template coercion, including its string hint and symbol failures.
      const key = `${ref.recordId}:${role}:${repKey}`

      const indices = assignmentMap.get(key)

      if (!indices) {
        assignmentMap.set(key, [i])
      } else {
        indices.push(i)
      }
    }
  })

  for (const [key, indices] of assignmentMap) {
    if (indices.length > 1) {
      errors.push({
        code: 'duplicate_assignment',
        field: `spec.wells`,
        message: `duplicate assignment (sample:role:replicate ${key}) at well indices ${indices.join(', ')}`,
      })
    }
  }

  if (isInput(validationInput, validation)) {
    const requiredRoles = validation.requiredRoles

    if (isInput(arrayInput, requiredRoles)) {
      const presentRoles = new Set(
        wells
          .filter((w) => isInput(wellInput, w))
          .map((w) => w.role)
          .filter((r): r is string => isString(r)),
      )

      for (const required of requiredRoles) {
        if (isInput(roleInput, required)) {
          if (!presentRoles.has(required)) {
            errors.push({
              code: 'missing_required_role',
              field: 'spec.validation.requiredRoles',
              message: `required role "${required}" is not present on the plate`,
            })
          }
        }
      }
    }

    const volMin = validation.volumeMin
    const volMax = validation.volumeMax

    if (volMin !== undefined && !isNumber(volMin)) {
      errors.push({
        code: 'invalid_value',
        field: 'spec.validation.volumeMin',
        message: 'volumeMin must be a number',
      })
    }

    if (volMax !== undefined && !isNumber(volMax)) {
      errors.push({
        code: 'invalid_value',
        field: 'spec.validation.volumeMax',
        message: 'volumeMax must be a number',
      })
    }

    if (isNumber(volMin) && isNumber(volMax) && volMin > volMax) {
      errors.push({
        code: 'invalid_value',
        field: 'spec.validation',
        message: 'volumeMin must not exceed volumeMax',
      })
    }

    if (isNumber(volMin) || isNumber(volMax)) {
      wells.forEach((well, i) => {
        if (!isInput(wellInput, well)) return
        const vol = well.volume

        if (!isInput(volumeInput, vol) || !isNumber(vol.value)) return

        if (isNumber(volMin) && vol.value < volMin) {
          errors.push({
            code: 'invalid_volume',
            field: `spec.wells[${i}].volume`,
            // eslint-disable-next-line @typescript-eslint/no-base-to-string, @typescript-eslint/restrict-template-expressions -- Preserve native unit coercion in diagnostics for malformed volumes; JSON formatting changes reported evidence and symbol failures.
            message: `volume ${vol.value} ${vol.unit ?? ''} is below minimum ${volMin}`,
          })
        }

        if (isNumber(volMax) && vol.value > volMax) {
          errors.push({
            code: 'invalid_volume',
            field: `spec.wells[${i}].volume`,
            // eslint-disable-next-line @typescript-eslint/no-base-to-string, @typescript-eslint/restrict-template-expressions -- Preserve native unit coercion in diagnostics for malformed volumes; JSON formatting changes reported evidence and symbol failures.
            message: `volume ${vol.value} ${vol.unit ?? ''} exceeds maximum ${volMax}`,
          })
        }
      })
    }
  }

  return errors
}

export function validatePlateMapPayload<Value>(
  payload: Value,
): PlateMapSpecError[] {
  if (!isInput(payloadInput, payload)) {
    return [{ code: 'invalid_shape', message: 'payload must be an object' }]
  }

  if (Object.keys(payload).length === 0) return []

  const errors: PlateMapSpecError[] = []

  if (!isNonEmptyString(payload.title)) {
    errors.push({
      code: 'missing_field',
      field: 'title',
      message: 'title is required and must be a non-empty string',
    })
  }

  if (payload.spec === undefined || payload.spec === null) {
    errors.push({
      code: 'missing_field',
      field: 'spec',
      message: 'spec is required',
    })
  } else {
    errors.push(...validatePlateMapSpec(payload.spec))
  }

  if (payload.provenance !== undefined && payload.provenance !== null) {
    if (!isString(payload.provenance)) {
      errors.push({
        code: 'invalid_value',
        field: 'provenance',
        message: 'provenance must be a string',
      })
    }
  }

  return errors
}

export function wellsToPlateWells(spec: PlateMapSpec): Array<{
  row: number
  col: number
  label: string
  role: AssignmentRole
  sampleRef?: SampleRef
  volume?: Volume
  replicate?: number
  notes?: string
}> {
  return spec.wells.map((w) => {
    const roleLabel = ROLE_STYLES[w.role].label
    const parts = [w.wellCode, roleLabel]

    if (w.sampleRef) {
      parts.push(w.sampleRef.identifier)
    }

    if (w.replicate) {
      parts.push(`rep ${w.replicate}`)
    }

    return {
      row: w.row,
      col: w.col,
      label: parts.join(' · '),
      role: w.role,
      sampleRef: w.sampleRef,
      volume: w.volume,
      replicate: w.replicate,
      notes: w.notes,
    }
  })
}

export function defaultPlateMapSpec(): PlateMapSpec {
  return {
    specVersion: PLATE_MAP_SPEC_VERSION,
    format: '96_well',
    rows: FORMAT_DIMENSIONS['96_well'].rows,
    cols: FORMAT_DIMENSIONS['96_well'].cols,
    wells: [],
    validation: {},
  }
}

export type LiveSampleObservation =
  | { status: 'loading' }
  | { status: 'found'; archivedAt: string | null }
  | { status: 'not_found' }
  | { status: 'restricted' }
  | { status: 'error' }

export type WellSampleState =
  | 'unassigned'
  | 'loading'
  | 'active'
  | 'archived'
  | 'missing'
  | 'restricted'
  | 'error'

export interface WellSampleResolution {
  state: WellSampleState
  recordId: string

  snapshotOnly: boolean
}

export function resolveWellSample(
  well: WellAssignment,
  live?: LiveSampleObservation,
): WellSampleResolution | null {
  const ref = well.sampleRef

  if (!ref) return null

  if (!live) {
    return {
      state: ref.archived ? 'archived' : 'active',
      recordId: ref.recordId,
      snapshotOnly: true,
    }
  }

  switch (live.status) {
    case 'loading':
      return { state: 'loading', recordId: ref.recordId, snapshotOnly: false }
    case 'found':
      return {
        state: live.archivedAt || ref.archived ? 'archived' : 'active',
        recordId: ref.recordId,
        snapshotOnly: false,
      }
    case 'not_found':
      return { state: 'missing', recordId: ref.recordId, snapshotOnly: false }
    case 'restricted':
      return {
        state: 'restricted',
        recordId: ref.recordId,
        snapshotOnly: false,
      }
    case 'error':
      return { state: 'error', recordId: ref.recordId, snapshotOnly: false }
  }
}

export function liveSampleObservationFromQuery(query: {
  data: { archivedAt: string | null } | null | undefined
  error: unknown
  isLoading: boolean
}): LiveSampleObservation {
  if (query.isLoading) return { status: 'loading' }

  if (query.error) {
    return isForbiddenError(query.error)
      ? { status: 'restricted' }
      : { status: 'error' }
  }

  if (!query.data) return { status: 'not_found' }

  return { status: 'found', archivedAt: query.data.archivedAt }
}

function isForbiddenError<Value>(error: Value): boolean {
  if (!isInput(errorInput, error)) return false
  const record = error

  if (record.status === 403 || record.statusCode === 403) return true

  const message = isString(record.message) ? record.message : String(error)

  return /403|forbidden|permission denied|not permitted|unauthorised|unauthorized/i.test(
    message,
  )
}

export interface WellSelectionContext {
  wellCode: string
  row: number
  col: number
  assigned: boolean
  well: WellAssignment | null
  sampleRef: SampleRef | null
  resolution: WellSampleResolution | null
}

export function wellSelectionContext(
  spec: PlateMapSpec,
  code: string,
  live?: Map<string, LiveSampleObservation>,
): WellSelectionContext | null {
  if (!isValidWellCode(code, spec.rows, spec.cols)) return null
  const parsed = parseWellCode(code)

  if (!parsed) return null
  const well = spec.wells.find((w) => w.wellCode === code) ?? null

  const observation = well?.sampleRef
    ? live?.get(well.sampleRef.recordId)
    : undefined

  return {
    wellCode: code,
    row: parsed.row,
    col: parsed.col,
    assigned: well !== null,
    well,
    sampleRef: well?.sampleRef ?? null,
    resolution: well ? resolveWellSample(well, observation) : null,
  }
}
