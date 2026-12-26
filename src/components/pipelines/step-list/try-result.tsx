import { useState } from 'react'

import { t } from '#/copy'
import { TrialPanel } from '#/components/pipelines/trial-panel'
import { Notice } from '#/components/ui/alert'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
} from '#/components/ui/dialog'
import { BoardButton } from '#/features/pipelines/board/board'
import { usePipelineEditor } from './use-pipeline-editor'

/** How the last Try went, over the rows it left. */
export function TryResult() {
  const editor = usePipelineEditor()
  const [open, setOpen] = useState(false)
  const result = editor.trialResult

  if (!result) {
    return null
  }

  const { report } = result
  const stale = result.ranWith !== editor.configKey

  return (
    <section
      aria-label={t('data.stepList.tryResult')}
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-4 py-2 text-label"
    >
      {report.ok ? (
        <p className="m-0">
          {report.stoppedAt
            ? t('data.stepList.tryStopped', { count: report.preview.rowCount })
            : t('data.stepList.tryOk', {
                rows: report.preview.rowCount,
                seconds: (report.durationMs / 1000).toFixed(1),
              })}
        </p>
      ) : (
        <Notice tone="bad" className="w-full">
          {report.errorMessage}
        </Notice>
      )}
      {stale ? (
        <p className="m-0 text-warn-text">
          {t('data.trialPanel.changedDraftAfterRan')}
        </p>
      ) : null}
      <div className="ml-auto flex gap-1.5">
        <BoardButton size="sm" onClick={() => setOpen(true)}>
          {t('data.stepList.showRows')}
        </BoardButton>
        <BoardButton
          size="sm"
          icon="play"
          disabled={editor.tryDraft.isPending || !editor.canSave}
          onClick={() =>
            editor.trialDetails
              ? editor.tryDraft.mutate(editor.trialDetails)
              : editor.startTrial()
          }
        >
          {stale
            ? t('data.trialPanel.tryNewDraft')
            : t('common.actions.tryAgain')}
        </BoardButton>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader title={t('data.trialPanel.ariaTryDraftResult')} />
          <DialogBody>
            <TrialPanel
              result={report}
              stale={stale}
              onTryAgain={() => {
                setOpen(false)

                if (editor.trialDetails)
                  editor.tryDraft.mutate(editor.trialDetails)
                else editor.startTrial()
              }}
            />
          </DialogBody>
        </DialogContent>
      </Dialog>
    </section>
  )
}
