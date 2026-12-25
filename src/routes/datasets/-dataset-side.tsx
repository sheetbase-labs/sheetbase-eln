import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import type { DatasetListRow } from '#/components/datasets/datasets-data'
import { RecordPickerDialog } from '#/components/record-picker/record-picker'
import {
  RecordProperties,
  RecordSide,
} from '#/components/record-page/record-side-panel'
import { RecordLinksSection } from '#/components/knowledge/record-links-section'
import { Button } from '#/components/ui/button'
import { ObjectLink } from '#/components/ui/object-link'
import { toast } from '#/components/ui/sonner'
import { notebookDataClient } from '#/lib/notebook-data'
import { t } from '#/copy'

import type { DatasetVersion } from './$datasetId'

export function DatasetSidePanel({
  dataset,
  versions,
}: {
  dataset: DatasetListRow
  versions: readonly DatasetVersion[]
}) {
  const project = useQuery({
    queryKey: ['ui-port', 'dataset-project-title', dataset.projectId],
    enabled: Boolean(dataset.projectId),
    queryFn: () =>
      notebookDataClient
        .list<{ id: string; title: string }>(
          'projects',
          `?id=eq.${dataset.projectId}&select=id,title&limit=1`,
        )
        .then((rows) => rows.at(0) ?? null),
  })

  const latest = versions.at(0)

  return (
    <RecordSide
      properties={
        <RecordProperties
          action={
            dataset.experimentId ? null : <LinkToExperiment dataset={dataset} />
          }
          items={[
            {
              label: t('data.datasetOverview.project'),
              value: dataset.projectId ? (
                project.data?.title ? (
                  <ObjectLink
                    kind="project"
                    id={dataset.projectId}
                    mono={false}
                  >
                    {project.data.title}
                  </ObjectLink>
                ) : project.isLoading ? null : (
                  t('data.datasetOverview.restrictedProject')
                )
              ) : null,
            },
            {
              label: t('data.datasetOverview.experiment'),
              value: dataset.experimentId ? (
                <ObjectLink
                  kind="experiment"
                  identifier={dataset.experimentId}
                />
              ) : null,
            },
            {
              label: t('data.datasetOverview.snapshots'),
              value: latest
                ? `${versions.length} · latest ${latest.label}`
                : null,
            },
          ]}
        />
      }
      extra={<RecordLinksSection recordId={dataset.uuid} limit={8} />}
    />
  )
}

function LinkToExperiment({ dataset }: { dataset: DatasetListRow }) {
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()

  const link = useMutation({
    mutationFn: async (items: { id: string; identifier: string }[]) => {
      const experiment = items.at(0)

      if (!experiment) return
      await notebookDataClient.rpc('create_record_link', {
        p_source_record_id: experiment.id,
        p_target_kind: 'dataset',
        p_target_identifier: dataset.id,
        p_link_type: 'dataset',
        p_target_record_id: null,
      })
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['ui-port'] })
      toast(t('data.datasetOverview.datasetLinkedExperiment'))
    },
    onError: (error) =>
      toast.error(t('data.datasetOverview.couldLinkDataset'), {
        description:
          error instanceof Error
            ? error.message
            : t('data.datasetOverview.linkRefused'),
      }),
  })

  return (
    <>
      <Button
        variant="quiet"
        size="sm"
        icon="link"
        onClick={() => setOpen(true)}
      >
        {t('data.datasetOverview.linkExperiment')}
      </Button>
      {open ? (
        <RecordPickerDialog
          open={open}
          onOpenChange={setOpen}
          title={t('data.datasetOverview.linkExperiment2')}
          allowed={['Experiment']}
          confirmLabel={() => t('data.datasetOverview.link')}
          onPick={(items) => link.mutate(items)}
        />
      ) : null}
    </>
  )
}
