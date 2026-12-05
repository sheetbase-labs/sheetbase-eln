import { isDatasetDetailTab } from '#/components/datasets/dataset-detail-tabs'
import type { DatasetDetailTab } from '#/components/datasets/dataset-detail-tabs'

export interface DatasetDetailSearch {
  view?: DatasetDetailTab
}

export function parseDatasetDetailSearch(search: {
  view?: unknown
}): DatasetDetailSearch {
  return {
    view: isDatasetDetailTab(search.view) ? search.view : undefined,
  }
}

export const datasetVersionsQueryKey = (datasetId: string) =>
  ['ui-port', 'dataset-versions', datasetId] as const
