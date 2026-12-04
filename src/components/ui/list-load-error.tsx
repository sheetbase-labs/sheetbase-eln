import { EmptyState } from '#/components/ui/empty-state'
import { Button } from '#/components/ui/button'
import { t } from '#/copy'

export function ListLoadError({
  list,
  onRetry,
  retrying = false,
}: {
  list: string
  onRetry: () => void
  retrying?: boolean
}) {
  return (
    <div role="alert" data-testid="list-load-error">
      <EmptyState
        icon="warn"
        title={t('common.errors.listLoadFailedTitle', { list })}
        description={t('common.errors.listLoadFailedBody')}
        action={
          <Button onClick={onRetry} disabled={retrying}>
            {retrying
              ? t('common.states.retrying')
              : t('common.actions.tryAgain')}
          </Button>
        }
      />
    </div>
  )
}
