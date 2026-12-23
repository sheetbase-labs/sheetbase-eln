import { AnalysisBlockResult } from '#/components/notebook/analysis-block-result'
import { analysisDefinition } from '#/components/notebook/scientific-payload'
import { t } from '#/copy'
import { runFrozenSheetAnalysis } from '#/lib/frozen-sheet-analysis'
import type { FrozenSheetEvidence } from '#/lib/sheet-evidence'

/**
 * The numbers of an analysis that reads a notebook sheet, worked out from the
 * sheet as it was frozen at submission, so the reviewer signs what they see.
 * Null when the block carries no saved settings or its sheet was not frozen.
 */
export function FrozenSheetAnalysis({
  settings,
  evidence,
}: {
  settings: unknown
  evidence: readonly FrozenSheetEvidence[]
}) {
  const parsed = analysisDefinition.safeParse(settings)

  if (!parsed.success || parsed.data.kind === 'chart') return null

  const run = runFrozenSheetAnalysis(parsed.data, evidence)

  if (!run) return null

  const { executed, rows, columns, limits } = run

  return (
    <section
      aria-label={t('projects.documentReview.sheetAnalysisTitle')}
      className="space-y-2"
    >
      <p className="text-xs font-semibold text-fg">
        {t('projects.documentReview.sheetAnalysisTitle')}
      </p>
      {executed.ok ? (
        <AnalysisBlockResult
          statistic={parsed.data}
          result={executed.result}
          rows={rows}
          columns={columns}
          limits={limits}
        />
      ) : (
        <p role="alert" className="text-xs text-danger-text">
          {t('projects.documentReview.sheetAnalysisFailed', {
            code: executed.error.code,
          })}
        </p>
      )}
      <p className="text-xs text-fg-muted">
        {t('projects.documentReview.sheetAnalysisNote')}
      </p>
    </section>
  )
}
