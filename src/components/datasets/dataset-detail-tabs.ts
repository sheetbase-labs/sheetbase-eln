import { z } from 'zod'
import { DataClientError } from '#/lib/data-client'

export const datasetDetailTabs = ['imports', 'used-by', 'history'] as const

export type DatasetDetailTab = (typeof datasetDetailTabs)[number]

const datasetDetailTabSchema = z.enum(datasetDetailTabs)

export function isDatasetDetailTab(value: unknown): value is DatasetDetailTab {
  return datasetDetailTabSchema.safeParse(value).success
}

export type DatasetTabAccess = 'denied' | 'error'

export function classifyDatasetTabAccess(
  cause: unknown,
): DatasetTabAccess | null {
  if (!cause) return null

  if (
    cause instanceof DataClientError &&
    (cause.code === 'permission_denied' ||
      cause.code === 'unauthenticated' ||
      cause.code === '42501')
  ) {
    return 'denied'
  }

  return 'error'
}
