import { t } from '#/copy'
import { cn } from '#/lib/utils'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'

export interface ConflictBannerProps {
  message: string

  serverPreview: string
  onUseServer: () => void
  onKeepLocal: () => void

  retrying?: boolean
  className?: string
}

export function ConflictBanner({
  message,
  serverPreview,
  onUseServer,
  onKeepLocal,
  retrying,
  className,
}: ConflictBannerProps) {
  return (
    <Notice
      tone="bad"
      data-conflict-banner
      title={message}
      className={cn('mt-2', className)}
      action={
        <>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={onUseServer}
            data-conflict-use-server
          >
            {t('notebook.conflict.useServer')}
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={onKeepLocal}
            disabled={retrying}
            data-conflict-keep-local
          >
            {retrying
              ? t('common.states.retrying')
              : t('common.actions.keepMyEdit')}
          </Button>
        </>
      }
    >
      <p className="mt-1 text-fg-muted">{t('notebook.conflict.latestSaved')}</p>
      <pre
        className="mt-1 max-h-32 overflow-auto rounded bg-surface-muted p-2 font-mono text-caption"
        data-conflict-server-preview
      >
        {serverPreview}
      </pre>
    </Notice>
  )
}
