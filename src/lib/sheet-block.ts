import { z } from 'zod'

export interface SheetPayload {
  instanceId?: unknown
}

const instanceIdValue = z.string()

export function sheetBlockInstanceId(payload: SheetPayload): string | null {
  return instanceIdValue.safeParse(payload.instanceId).data ?? null
}

export function isCanonicalSheetBlock(payload: SheetPayload): boolean {
  return sheetBlockInstanceId(payload) !== null
}
