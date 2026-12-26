import { Link } from '@tanstack/react-router'
import { z } from 'zod'
import { ObjectLink } from '#/components/ui/object-link'

import { rich, t } from '#/copy'
import { Button } from '#/components/ui/button'
import { Notice } from '#/components/ui/alert'
import { Muted } from '#/components/ui/layout'
import { PreviewTable } from '#/components/pipelines/preview-table'
import type { PipelineConfig } from '#/lib/pipelines/config'
import { actionsTaken } from '#/components/pipelines/actions-taken'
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
  config,
}: {
  run: Pick<PipelineRunWire, 'result'>
  /** The version that ran, to name the actions the run took. */
  config: Partial<PipelineConfig>
  pipelineId: string
  outputs: PipelineRunOutputWire[]

  datasetNames: Record<string, string>
}) {
  const preview = readResultPreview(run.result)
  const actions = actionsTaken(run.result, config.steps ?? [])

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

      {actions.length ? (
        <Notice tone="info" icon="check" title={t('data.runResult.actionsRan')}>
          {actions
            .map((taken) => t('data.runResult.actionCount', taken))
            .join(' · ')}
        </Notice>
      ) : null}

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
                      <ObjectLink kind="dataset" id={output.dataset_id}>
                        {text}
                      </ObjectLink>
                    ),
                  },
                )}
              </Notice>
            </li>
          ))}
        </ul>
      ) : actions.length ? null : (
        <NothingSaved pipelineId={pipelineId} config={config} />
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

function NothingSaved({
  pipelineId,
  config,
}: {
  pipelineId: string
  config: Partial<PipelineConfig>
}) {
  const savesDataset = (config.output?.mode ?? 'none') !== 'none'

  return (
    <Notice
      tone="warn"
      title={t('data.runResult.nothingSaved')}
      action={
        savesDataset ? undefined : (
          <Button
            size="sm"
            nativeButton={false}
            render={
              <Link to="/pipelines/$pipelineId/steps" params={{ pipelineId }} />
            }
          >
            {t('data.runResult.setOutput')}
          </Button>
        )
      }
    >
      {savesDataset
        ? t('data.runResult.runSavedNothing')
        : t('data.runResult.pipelineHasOutputSo')}
    </Notice>
  )
}
