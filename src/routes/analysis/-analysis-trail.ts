import { useQuery } from '@tanstack/react-query'

import { t } from '#/copy'
import { useDatasetSummaries } from '#/components/datasets/datasets-data'
import type { DatasetListRow } from '#/components/datasets/datasets-data'
import type { Crumb } from '#/components/ui/breadcrumb'
import { fetchProject, notebookDataClient } from '#/lib/notebook-data'

export interface AnalysisPlace {
  source: DatasetListRow | null
  projectId: string | null
  projectTitle: string | null

  // False while the dataset or its project's name is still being read. The
  // trail is drawn whole once this is true: drawn earlier with a stand-in name,
  // it moves every link after it when the name arrives, under a click.
  ready: boolean
}

export function useAnalysisPlace(datasetId: string | null): AnalysisPlace {
  const summaries = useDatasetSummaries()
  const source = summaries.data?.find((d) => d.uuid === datasetId) ?? null
  const projectId = source?.projectId ?? null

  const project = useQuery({
    queryKey: ['ui-port', 'analysis', 'source-project', projectId ?? ''],
    queryFn: () =>
      projectId ? fetchProject(notebookDataClient, projectId) : null,
    enabled: Boolean(projectId),
  })

  return {
    source,
    projectId,
    projectTitle: project.data?.title ?? null,
    ready:
      datasetId === null ||
      (!summaries.isLoading && (!projectId || !project.isPending)),
  }
}

export function analysisTrail({
  place,
  label,
}: {
  place: AnalysisPlace

  label: string
}): Crumb[] {
  const { source, projectId, projectTitle } = place

  if (!place.ready) return []

  const fromAnalysis: Crumb = {
    label: t('data.analysisPage.analysis'),
    link: { to: '/analysis' },
  }

  return [
    ...(source
      ? [
          ...(projectId
            ? [
                {
                  label: projectTitle ?? t('data.analysisPage.project'),
                  link: {
                    to: '/projects/$projectId' as const,
                    params: { projectId },
                  },
                },
              ]
            : []),
          ...(source.experimentId
            ? [
                {
                  label: source.experimentId,
                  mono: true,
                  link: {
                    to: '/experiments/$expId' as const,
                    params: { expId: source.experimentId },
                  },
                },
              ]
            : []),
          {
            label: source.id,
            mono: true,
            link: {
              to: '/datasets/$datasetId' as const,
              params: { datasetId: source.uuid },
            },
          },
        ]
      : [fromAnalysis]),
    { label, mono: true },
  ]
}
