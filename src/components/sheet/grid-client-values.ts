import { z } from 'zod'

import type {
  SheetbaseGridCellValue,
  SheetbaseGridJsonValue,
} from './sheetbase-grid'

export const sheetbaseGridCellValueSchema: z.ZodType<SheetbaseGridCellValue> =
  z.union([z.json(), z.date()])

function isGridArray(
  value: SheetbaseGridCellValue,
): value is readonly SheetbaseGridJsonValue[] {
  return Array.isArray(value)
}

export function gridStoredText(
  value: SheetbaseGridCellValue | undefined,
): string {
  if (value == null) return ''

  if (value instanceof Date) return value.toString()

  if (isGridArray(value)) return value.map(gridStoredText).join(',')

  if (value instanceof Object) return '[object Object]'

  return String(value)
}
