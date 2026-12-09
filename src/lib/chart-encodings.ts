import { CHART_TYPES_NULL_X } from '#/lib/chart-spec'
import type { ChartColumn, ChartSpec, ChartType } from '#/lib/chart-spec'

export const CHART_ROLES = ['x', 'y', 'colour', 'size', 'facet'] as const

export type ChartRole = (typeof CHART_ROLES)[number]

export const FIELD_DRAG_TYPE = 'text/x-field'

export const ROLE_SPEC_KEY: Record<
  ChartRole,
  'x' | 'y' | 'color' | 'size' | 'facet'
> = {
  x: 'x',
  y: 'y',
  colour: 'color',
  size: 'size',
  facet: 'facet',
}

export const ROLE_LABEL: Record<ChartRole, string> = {
  x: 'X-axis',
  y: 'Y-axis',
  colour: 'Colour',
  size: 'Size',
  facet: 'Facet',
}

export const FIELD_GROUPS = ['Measured', 'Derived', 'Run metadata'] as const

export type FieldGroup = (typeof FIELD_GROUPS)[number]

const MEASURED_LOGICAL_TYPES = ['decimal', 'integer']
const CATEGORY_LOGICAL_TYPES = ['category', 'text', 'boolean']

export function isMeasuredColumn(column: ChartColumn): boolean {
  return MEASURED_LOGICAL_TYPES.includes(column.logicalType)
}

export function isCategoryColumn(column: ChartColumn): boolean {
  return CATEGORY_LOGICAL_TYPES.includes(column.logicalType)
}

export function fieldGroup(column: ChartColumn): FieldGroup {
  return isMeasuredColumn(column) ? 'Measured' : 'Run metadata'
}

export function groupedFields(
  columns: ChartColumn[],
): { group: FieldGroup; columns: ChartColumn[] }[] {
  return FIELD_GROUPS.map((group) => ({
    group,
    columns: columns.filter((column) => fieldGroup(column) === group),
  })).flatMap((entry) => (entry.columns.length > 0 ? [entry] : []))
}

export type RoleCheck = { ok: true } | { ok: false; reason: string }

export function roleAvailableForType(
  role: ChartRole,
  type: ChartType,
): RoleCheck {
  if (
    role === 'x' &&
    CHART_TYPES_NULL_X.some((candidate) => candidate === type)
  )
    return {
      ok: false,
      reason: `A ${type} chart has no X-axis mapping.`,
    }

  if (type === 'heatmap' && (role === 'colour' || role === 'size'))
    return {
      ok: false,
      reason: `A heatmap has no ${ROLE_LABEL[role].toLowerCase()} encoding; its cells are row counts or a value field.`,
    }

  return { ok: true }
}

export function checkAssignment(
  role: ChartRole,
  column: ChartColumn,
  type: ChartType,
): RoleCheck {
  const availability = roleAvailableForType(role, type)

  if (!availability.ok) return availability

  if (role === 'colour' || role === 'facet')
    return isCategoryColumn(column)
      ? { ok: true }
      : {
          ok: false,
          reason: `${ROLE_LABEL[role]} needs a category field; “${column.label}” is ${column.logicalType}.`,
        }

  // Strip and violin charts draw one group per category, so X takes one.
  if (role === 'x' && (type === 'strip' || type === 'violin'))
    return isCategoryColumn(column) || isMeasuredColumn(column)
      ? { ok: true }
      : {
          ok: false,
          reason: `${ROLE_LABEL[role]} needs a category or a number; “${column.label}” is ${column.logicalType}.`,
        }

  return isMeasuredColumn(column)
    ? { ok: true }
    : {
        ok: false,
        reason: `${ROLE_LABEL[role]} needs a measured number; “${column.label}” is ${column.logicalType}.`,
      }
}

export function columnsForRole(
  role: ChartRole,
  columns: ChartColumn[],
  type: ChartType,
): ChartColumn[] {
  if (!roleAvailableForType(role, type).ok) return []

  return columns.filter((column) => checkAssignment(role, column, type).ok)
}

export function boundFieldId(spec: ChartSpec, role: ChartRole): string | null {
  return spec.fields[ROLE_SPEC_KEY[role]]?.fieldId ?? null
}
