import { t } from '#/copy'
import type {
  AnalysisDefinition,
  AnalysisResult,
} from '#/lib/analysis-definition'
import type { DatasetRowInput } from '#/lib/dataset-product'
import type { RecordedAnalysis } from '#/lib/analysis-results-record'
import { AnalysisBlockResult } from './analysis-block-result'
import type { ColumnLabel } from './analysis-block-result'

/**
 * An analysis's numbers as the server stored them at submission. A failed
 * record says why in plain words; a missing one says it is on its way, or that
 * recording failed. Nothing here works a number out.
 */
export function RecordedStatistic({
  statistic,
  rows,
  columns,
  recorded,
  recordingFailed,
}: {
  statistic: AnalysisDefinition
  rows: readonly DatasetRowInput[]
  columns: readonly ColumnLabel[]
  recorded: RecordedAnalysis | undefined
  recordingFailed: boolean
}) {
  if (!recorded)
    return recordingFailed ? (
      <p role="alert" className="text-caption text-danger-text">
        {t('projects.documentReview.sheetAnalysisNotRecorded')}
      </p>
    ) : (
      <p className="text-caption text-fg-muted">
        {t('projects.documentReview.sheetAnalysisPending')}
      </p>
    )

  if (recorded.status !== 'computed' || !recorded.result)
    return (
      <p role="alert" className="text-caption text-danger-text">
        {recorded.error}
      </p>
    )

  const result: AnalysisResult = recorded.result

  return (
    <>
      <AnalysisBlockResult
        statistic={statistic}
        result={result}
        rows={rows}
        columns={columns}
        limits={recorded.limits}
      />
      <p className="text-caption text-fg-muted">
        {t(
          recorded.added_after_submission
            ? 'projects.documentReview.sheetAnalysisAddedLater'
            : 'projects.documentReview.sheetAnalysisRecorded',
          { version: recorded.engine_version },
        )}
      </p>
    </>
  )
}
