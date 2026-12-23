import { Link } from '@tanstack/react-router'
import { z } from 'zod'

import { rich, t } from '#/copy'
import { Button } from '#/components/ui/button'
import { Notice } from '#/components/ui/alert'
import { Muted } from '#/components/ui/layout'
import { PreviewTable } from '#/components/pipelines/preview-table'
import { readResultPreview } from '#/lib/pipelines/result-preview'
import type {
  PipelineRunOutputWire,
  PipelineRunWire,
} from '#/lib/pipelines/types'
import { SectionHeading } from '#/components/ui/section-heading'

export function RunResult({
  run,
  pipelineId,
  outputs,
  datasetNames,
}: {
  run: Pick<PipelineRunWire, 'result'>
  pipelineId: string
  outputs: PipelineRunOutputWire[]

  datasetNames: Record<string, string>
}) {
  const preview = readResultPreview(run.result)

  const rowCount =
    preview?.rowCount ??
    z.number().nullable().catch(null).parse(run.result.rowCount)

  return (
    <section
      aria-label={t('data.runResult.ariaResult')}
      className="flex flex-col gap-3"
    >
      <SectionHeading level="small">
        {t('data.runResult.ariaResult')}
      </SectionHeading>

      {outputs.length ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {outputs.map((output) => (
            <li key={output.id}>
              <Notice
                tone="info"
                icon="check"
                action={
                  <Button
                    size="sm"
                    nativeButton={false}
                    render={
                      <Link
                        to="/datasets/$datasetId/snapshots"
                        params={{ datasetId: output.dataset_id }}
                      />
                    }
                  >
                    {t('data.runResult.openDataset')}
                  </Button>
                }
              >
                {rich(
                  rowCount === null
                    ? 'data.runResult.savedTo'
                    : 'data.runResult.rowsSavedTo',
                  {
                    count: rowCount ?? 0,
                    name:
                      datasetNames[output.dataset_id] ??
                      t('data.runResult.theDataset'),
                    label: output.label,
                    dataset: (text) => (
                      <Link
                        to="/datasets/$datasetId"
                        params={{ datasetId: output.dataset_id }}
                        className="font-semibold underline"
                      >
                        {text}
                      </Link>
                    ),
                  },
                )}
              </Notice>
            </li>
          ))}
        </ul>
      ) : (
        <Notice
          tone="warn"
          title={t('data.runResult.nothingSaved')}
          action={
            <Button
              size="sm"
              nativeButton={false}
              render={
                <Link
                  to="/pipelines/$pipelineId/steps"
                  params={{ pipelineId }}
                />
              }
            >
              {t('data.runResult.setOutput')}
            </Button>
          }
        >
          {t('data.runResult.pipelineHasOutputSo')}
        </Notice>
      )}

      {preview && preview.columns.length ? (
        <PreviewTable preview={preview} keptAll={outputs.length > 0} />
      ) : rowCount !== null ? (
        <Muted>
          {rowCount === 0
            ? t('data.runResult.transformReturnedRows')
            : t('data.runResult.computedRunOlderThan', { count: rowCount })}
        </Muted>
      ) : null}
    </section>
  )
}
