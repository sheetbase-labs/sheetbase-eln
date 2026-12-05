import type { QueryClient } from '@tanstack/react-query'

import { datasetListQueryKeys } from '#/components/datasets/datasets-data'
import { importQueryKeys } from '#/lib/import/data'

export function invalidateDatasetLanding(
  queryClient: QueryClient,
  datasetId: string,
): void {
  void queryClient.invalidateQueries({ queryKey: ['datasets'] })
  void queryClient.invalidateQueries({ queryKey: datasetListQueryKeys.page })
  void queryClient.invalidateQueries({
    queryKey: importQueryKeys.imports(datasetId),
  })
}
