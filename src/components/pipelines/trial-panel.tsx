import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import { Notice } from '#/components/ui/alert'
import { Muted } from '#/components/ui/layout'
import { PreviewTable } from '#/components/pipelines/preview-table'
import { explainRunError } from '#/lib/pipelines/run-errors'
import type { PipelineTrialWire } from '#/lib/pipelines/types'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

const OUTPUT_NOTE: Record<'create' | 'append' | 'none', string> = {
  create: t('data.trialPanel.realRunWouldAdd'),
  append: t('data.trialPanel.realRunWouldAppend'),
  none: t('data.trialPanel.pipelineHasOutputSo'),
}

export function TrialPanel({
  result,
  stale,
  onTryAgain,
}: {
  result: PipelineTrialWire

  stale: boolean
  onTryAgain: () => void
}) {
  return (
    <Card
      render={<section />}
      tone="plain"
      aria-label={t('data.trialPanel.ariaTryDraftResult')}
      className="flex flex-col gap-3 border-border-subtle"
    >
      <div className="flex flex-wrap items-center gap-2">
        <SectionHeading level="small">
          {t('data.trialPanel.ariaTryDraftResult')}
        </SectionHeading>
        {stale ? (
          <span className="text-label text-warn-text">
            {t('data.trialPanel.changedDraftAfterRan')}
          </span>
        ) : null}
        <span className="flex-1" />
        <Button size="sm" icon="play" onClick={onTryAgain}>
          {stale
            ? t('data.trialPanel.tryNewDraft')
            : t('common.actions.tryAgain')}
        </Button>
      </div>

      {result.ok ? (
        <>
          <Notice tone="info" icon="check">
            {result.stoppedAt
              ? t('data.trialPanel.stoppedWhichWaitsPerson', {
                  step: result.stoppedAt.step,
                })
              : t('data.trialPanel.ranS', {
                  toFixed: (result.durationMs / 1000).toFixed(1),
                })}{' '}
            {t('data.trialPanel.nothingSaved', {
              value: OUTPUT_NOTE[result.wouldWrite],
            })}
          </Notice>
          {result.preview.columns.length ? (
            <PreviewTable preview={result.preview} />
          ) : (
            <Muted>{t('data.trialPanel.draftReturnedRows')}</Muted>
          )}
        </>
      ) : (
        <FailedTrial code={result.errorCode} message={result.errorMessage} />
      )}
    </Card>
  )
}

function FailedTrial({ code, message }: { code: string; message: string }) {
  const guidance = explainRunError(code)

  return (
    <Notice tone="bad" title={guidance.title}>
      <p className="m-0 whitespace-pre-wrap">{message}</p>
      <p className="m-0 mt-1">{guidance.hint}</p>
    </Notice>
  )
}
