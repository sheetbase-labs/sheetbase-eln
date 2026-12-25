import { useQuery } from '@tanstack/react-query'

import type { AnalysisViewWire } from '#/lib/analysis-studio-data'
import { notebookDataClient } from '#/lib/notebook-data'

export interface LinkedDatasetWire {
  id: string
  display_id: string | null
  name: string
  model: string | null
  row_count: number | string
  issue_count: number | string
  out_of_range_count: number | string
  missing_unit_count: number | string
}

/** An experiment's links name its datasets and analyses by ID (DS-0310). */
export function useLinkedDatasets(identifiers: readonly string[]) {
  return useQuery({
    queryKey: [
      'ui-port',
      'experiment',
      'result-datasets',
      identifiers.join(','),
    ],
    enabled: identifiers.length > 0,
    queryFn: () =>
      notebookDataClient.list<LinkedDatasetWire>(
        'rpc/dataset_list_summary',
        `?display_id=in.(${identifiers
          .map(encodeURIComponent)
          .join(
            ',',
          )})&select=id,display_id,name,model,row_count,issue_count,out_of_range_count,missing_unit_count`,
      ),
  })
}

export function useLinkedAnalyses(identifiers: readonly string[]) {
  return useQuery({
    queryKey: [
      'ui-port',
      'experiment',
      'result-analyses',
      identifiers.join(','),
    ],
    enabled: identifiers.length > 0,
    queryFn: () =>
      notebookDataClient.list<AnalysisViewWire>(
        'analysis_views',
        `?display_id=in.(${identifiers.map(encodeURIComponent).join(',')})&order=display_id.asc`,
      ),
  })
}
