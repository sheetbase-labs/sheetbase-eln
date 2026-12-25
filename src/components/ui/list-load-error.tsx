import { Notice } from '#/components/ui/alert'
import { EmptyState } from '#/components/ui/empty-state'
import { Button } from '#/components/ui/button'
import { DataClientError } from '#/lib/data-client'
import { listFailed } from '#/lib/list-failed'
import { t } from '#/copy'

function isDenied(error: Error | null | undefined): boolean {
  return (
    error instanceof DataClientError &&
    (error.code === 'permission_denied' ||
      error.status === 401 ||
      error.status === 403)
  )
}

/**
 * Something that should be on screen did not load. It takes the place of the
 * list, so a failed read never looks like an empty lab. `inline` is the one
 * line form, for a section inside a page that did load.
 */
export function ListLoadError({
  list,
  onRetry,
  retrying = false,
  error,
  inline = false,
}: {
  /** What did not load, as it reads mid-sentence: "samples", "this report". */
  list: string
  onRetry: () => void
  retrying?: boolean
  /** The failure, so a refusal says so and does not offer to try again. */
  error?: Error | null
  inline?: boolean
}) {
  const denied = isDenied(error)

  const title = t(
    denied
      ? 'common.errors.listDeniedTitle'
      : 'common.errors.listLoadFailedTitle',
    { list },
  )

  const body = t(
    denied
      ? 'common.errors.listDeniedBody'
      : 'common.errors.listLoadFailedBody',
  )

  const retry = denied ? undefined : (
    <Button
      size={inline ? 'sm' : undefined}
      onClick={onRetry}
      disabled={retrying}
    >
      {retrying ? t('common.states.retrying') : t('common.actions.tryAgain')}
    </Button>
  )

  return (
    <div role="alert" data-testid="list-load-error">
      {inline ? (
        <Notice
          tone={denied ? 'info' : 'bad'}
          icon={denied ? 'lock' : undefined}
          title={title}
          action={retry}
        >
          {body}
        </Notice>
      ) : (
        <EmptyState
          icon={denied ? 'lock' : 'warn'}
          title={title}
          description={body}
          action={retry}
        />
      )}
    </div>
  )
}

/**
 * Shows its children, or that they did not load. What an earlier read brought
 * stays when only the refresh failed.
 */
export function UnlessFailed({
  query,
  list,
  inline,
  children,
}: {
  query: {
    isError: boolean
    data: object | null | undefined
    error: Error | null
    isFetching: boolean
    refetch: () => Promise<object>
  }
  list: string
  inline?: boolean
  children: React.ReactNode
}) {
  if (!listFailed(query)) return children

  return (
    <ListLoadError
      inline={inline}
      list={list}
      error={query.error}
      onRetry={() => void query.refetch()}
      retrying={query.isFetching}
    />
  )
}
