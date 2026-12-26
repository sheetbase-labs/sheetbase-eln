import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import type { PipelineConfig } from '#/lib/pipelines/config'
import { isNoCodeKind } from '#/lib/pipelines/no-code/forms'
import { StepRows } from './step-rows'
import type { LiveSteps } from './use-live-steps'

/** The rows at the picked part of the pipeline, kept up as it changes. */
export function RowsPanel({
  config,
  live,
  index,
  reached = false,
  onChooseData,
}: {
  config: PipelineConfig
  live: LiveSteps
  /** The step whose rows to show; -1 for the data itself. */
  index: number
  /** The rows are about the step on show, which hands them on. */
  reached?: boolean
  onChooseData: () => void
}) {
  const first = config.inputs.at(0)
  const at = index >= 0 ? live.steps.at(index) : undefined
  const rows = index >= 0 ? at?.rows : first && live.previews[first.name]
  const removed = at?.before && rows ? at.before.rowCount - rows.rowCount : 0

  if (!rows)
    return (
      <NoRows
        config={config}
        index={index}
        updating={live.updating}
        onChooseData={onChooseData}
      />
    )

  return (
    <section
      aria-label={t('data.stepList.rowsCaption')}
      className="flex min-h-0 flex-1 flex-col max-md:min-h-[320px]"
    >
      <div className="flex min-h-9 flex-wrap items-center gap-x-3 border-b border-border px-4 py-1.5 text-label text-fg-muted">
        <span className="num font-medium text-fg">
          {reached && at && !at.own
            ? t('data.stepList.rowsReach', { count: rows.rowCount })
            : t('data.stepList.rowCount', { count: rows.rowCount })}
        </span>
        {removed > 0 ? (
          <span className="num">
            {t('data.stepList.rowsRemoved', { count: removed })}
          </span>
        ) : null}
        {at?.newColumns.length ? (
          <span className="text-link">
            {t('data.stepList.columnsAdded', {
              names: at.newColumns.join(', '),
            })}
          </span>
        ) : null}
        <span className="flex-1" />
        <span role="status" className="max-md:hidden">
          {live.updating
            ? t('data.stepList.rowsUpdating')
            : rows.rows.length < rows.rowCount
              ? t('data.stepList.rowsFirst', { count: rows.rows.length })
              : null}
        </span>
      </div>
      <div
        className="min-h-0 flex-1 overflow-auto"
        // A table wider than the page scrolls by keyboard too.
        tabIndex={0}
        role="group"
        aria-label={t('data.stepList.rowsCaption')}
      >
        <StepRows preview={rows} newColumns={at?.newColumns} />
      </div>
    </section>
  )
}

function NoRows({
  config,
  index,
  updating,
  onChooseData,
}: {
  config: PipelineConfig
  index: number
  updating: boolean
  onChooseData: () => void
}) {
  const unread = config.inputs.some((input) => !input.datasetId)
  const step = index >= 0 ? config.steps.at(index) : undefined

  if (!config.inputs.length || unread)
    return (
      <EmptyState
        title={t('data.stepList.noData')}
        className="py-10"
        action={
          index >= 0 ? (
            <Button size="sm" onClick={onChooseData}>
              {t('data.stepList.chooseData')}
            </Button>
          ) : undefined
        }
      />
    )

  if (updating)
    return (
      <EmptyState title={t('data.stepList.rowsUpdating')} className="py-10" />
    )

  return (
    <EmptyState
      className="py-10"
      title={
        step && step.kind !== 'sql' && !isNoCodeKind(step.kind)
          ? t('data.stepList.rowsOnTry')
          : t('data.stepList.rowsWhenDone')
      }
    />
  )
}
