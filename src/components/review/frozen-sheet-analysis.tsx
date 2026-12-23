import { AnalysisBlockResult } from '#/components/notebook/analysis-block-result'
import { analysisDefinition } from '#/components/notebook/scientific-payload'
import { t } from '#/copy'
import type { AnalysisDefinition } from '#/lib/analysis-definition'
import { frozenSheetData } from '#/lib/frozen-sheet-analysis'
import type { RecordedAnalysis } from '#/lib/analysis-results-record'
import type { FrozenSheetEvidence } from '#/lib/sheet-evidence'

/**
 * The numbers of an analysis that reads a notebook sheet, as the server
 * recorded them at submission, so the reviewer signs what they see and it does
 * not move if the fitting code changes. Null when the block carries no saved
 * settings. `recorded` is undefined until the numbers are in.
 */
export function FrozenSheetAnalysis({
  settings,
  evidence,
  recorded,
  recordingFailed = false,
}: {
  settings: unknown
  evidence: readonly FrozenSheetEvidence[]
  recorded: RecordedAnalysis | undefined
  recordingFailed?: boolean
}) {
  const parsed = analysisDefinition.safeParse(settings)

  const definition =
    parsed.success && parsed.data.kind !== 'chart' ? parsed.data : null

  if (!definition) return null

  return (
    <section
      aria-label={t('projects.documentReview.sheetAnalysisTitle')}
      className="space-y-2"
    >
      <p className="text-caption font-semibold text-fg">
        {t('projects.documentReview.sheetAnalysisTitle')}
      </p>
      {recorded?.status === 'computed' && recorded.result ? (
        <RecordedNumbers
          settings={definition}
          evidence={evidence}
          recorded={recorded}
          result={recorded.result}
        />
      ) : recorded ? (
        <p role="alert" className="text-caption text-danger-text">
          {recorded.error}
        </p>
      ) : recordingFailed ? (
        <p role="alert" className="text-caption text-danger-text">
          {t('projects.documentReview.sheetAnalysisNotRecorded')}
        </p>
      ) : (
        <p role="alert" className="text-caption text-danger-text">
          {t('projects.documentReview.sheetAnalysisFailed', {
            code: executed.error.code,
          })}
        </p>
      )}
      <p className="text-caption text-fg-muted">
        {t('projects.documentReview.sheetAnalysisNote')}
      </p>
    </section>
  )
}

function RecordedNumbers({
  settings,
  evidence,
  recorded,
  result,
}: {
  settings: AnalysisDefinition
  evidence: readonly FrozenSheetEvidence[]
  recorded: RecordedAnalysis
  result: NonNullable<RecordedAnalysis['result']>
}) {
  const data = frozenSheetData(settings, evidence)

  if (!data) return null

  return (
    <>
      <AnalysisBlockResult
        statistic={settings}
        result={result}
        rows={data.rows}
        columns={data.columns}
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
