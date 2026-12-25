import type { JSONType } from 'zod'
import { z } from 'zod'
import {
  ANALYSIS_METHOD_VERSION,
  validateAnalysisDefinition,
} from './analysis-definition'
import type { AnalysisBlockDefinition } from './analysis-definition'

export interface FrozenAnalysisColumn {
  fieldId: string
  label: string
  logicalType: string
  unit?: unknown
}

export interface FrozenDatasetProvenance {
  datasetId: string

  datasetVersionId: string

  schemaVersionNumber: number

  sourceDatasetRevision: number
  rowCount: number

  checksum: string
}

export interface FrozenAnalysis {
  revisionId: string | null
  frozenAt: string
  frozenByUserId: string

  definition: AnalysisBlockDefinition
  definitionName: string | null
  definitionVersion: number

  methodVersion?: number

  /** The chart style it was frozen with; none means the first. */
  chartStyle?: number

  exclusionPolicy?: 'include_flagged' | 'exclude_bound_fields'
  columns: FrozenAnalysisColumn[]
  datasetProvenance: FrozenDatasetProvenance[]
}

export function frozenAnalysisMethodVersion(
  frozen: FrozenAnalysis,
): number | null {
  const recorded = methodVersion.safeParse(frozen.methodVersion).data

  return recorded ?? null
}

export function frozenAnalysisMethodMismatch(
  frozen: FrozenAnalysis,
  currentMethodVersion: number = ANALYSIS_METHOD_VERSION,
): { recorded: number; current: number } | null {
  const recorded = frozenAnalysisMethodVersion(frozen)

  if (recorded === null || recorded === currentMethodVersion) return null

  return { recorded, current: currentMethodVersion }
}

export interface AnalysisBlockPayload {
  title?: string
  definitionId?: string
  provenance?: string
  frozen?: FrozenAnalysis | null
  /**
   * The settings of an analysis that reads a notebook sheet, kept with the
   * block so a review can work the numbers out from the frozen sheet.
   */
  definitionSnapshot?: JSONType
}

/** The settings to keep with a block, only when it reads a notebook sheet. */
export function sheetDefinitionSnapshot(
  definition: AnalysisBlockDefinition | undefined,
): JSONType | undefined {
  return definition?.datasets.at(0)?.sourceKind === 'sheet'
    ? z.json().parse(definition)
    : undefined
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type AnalysisBlockError = {
  field?: string
  message: string
}

const jsonObject = z.record(z.string(), z.unknown())

const uuidText = z.string().regex(UUID_RE)

const nonEmptyText = z.string().trim().min(1)

const rowCount = z.number().int()

const methodVersion = z.number().int().min(1)

export function validateAnalysisBlockPayload<Value>(
  payload: Value,
): AnalysisBlockError[] {
  const given = jsonObject.safeParse(payload)

  if (!given.success) return [{ message: 'payload must be an object' }]

  if (Object.keys(given.data).length === 0) return []
  const stored = given.data
  const errors: AnalysisBlockError[] = []

  if (!nonEmptyText.safeParse(stored['title']).success)
    errors.push({ field: 'title', message: 'title is required' })

  if (!uuidText.safeParse(stored['definitionId']).success)
    errors.push({
      field: 'definitionId',
      message: 'definitionId must be a saved analysis definition UUID',
    })

  if (
    stored['provenance'] !== undefined &&
    stored['provenance'] !== null &&
    !z.string().safeParse(stored['provenance']).success
  )
    errors.push({
      field: 'provenance',
      message: 'provenance must be a string when present',
    })

  if (stored['frozen'] !== undefined && stored['frozen'] !== null) {
    const frozenObject = jsonObject.safeParse(stored['frozen'])

    if (!frozenObject.success) {
      errors.push({
        field: 'frozen',
        message: 'frozen must be an object when present',
      })
    } else {
      const f = frozenObject.data

      if (!nonEmptyText.safeParse(f['frozenAt']).success)
        errors.push({
          field: 'frozen.frozenAt',
          message: 'frozen.frozenAt is required',
        })

      if (!nonEmptyText.safeParse(f['frozenByUserId']).success)
        errors.push({
          field: 'frozen.frozenByUserId',
          message: 'frozen.frozenByUserId is required',
        })

      const definition = jsonObject.safeParse(f['definition'])

      if (!definition.success) {
        errors.push({
          field: 'frozen.definition',
          message: 'frozen.definition is required',
        })
      } else {
        const defErrors = validateAnalysisDefinition(definition.data)
        errors.push(
          ...defErrors.map((e) => ({
            field: `frozen.definition.${e.field ?? ''}`,
            message: e.message,
          })),
        )
      }

      const columns = Array.isArray(f['columns']) ? f['columns'] : null

      const columnsValid =
        columns !== null &&
        columns.every((column) => {
          const parsed = jsonObject.safeParse(column)

          return (
            parsed.success && uuidText.safeParse(parsed.data['fieldId']).success
          )
        })

      if (!columnsValid)
        errors.push({
          field: 'frozen.columns',
          message:
            'frozen.columns must carry fieldId metadata for each bound field',
        })

      const provenanceRows = Array.isArray(f['datasetProvenance'])
        ? f['datasetProvenance']
        : null

      const provenanceValid =
        provenanceRows !== null &&
        provenanceRows.length === 1 &&
        provenanceRows.every((entry) => {
          const row = jsonObject.safeParse(entry)

          if (!row.success) return false
          const value = row.data

          return (
            uuidText.safeParse(value['datasetId']).success &&
            uuidText.safeParse(value['datasetVersionId']).success &&
            rowCount.safeParse(value['rowCount']).success &&
            nonEmptyText.safeParse(value['checksum']).success
          )
        })

      if (!provenanceValid)
        errors.push({
          field: 'frozen.datasetProvenance',
          message:
            'frozen.datasetProvenance must pin exactly one Dataset Version with rowCount and checksum',
        })

      if (
        f['methodVersion'] !== undefined &&
        !methodVersion.safeParse(f['methodVersion']).success
      )
        errors.push({
          field: 'frozen.methodVersion',
          message:
            'frozen.methodVersion must be a positive integer when present',
        })

      if (f['data'] !== undefined)
        errors.push({
          field: 'frozen.data',
          message:
            'frozen payloads pin Dataset Versions and must not embed rows',
        })
    }
  }

  return errors
}
