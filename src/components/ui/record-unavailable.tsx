import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import type { Crumb } from '#/components/ui/breadcrumb'
import { Button } from '#/components/ui/button'
import { PageHeader } from '#/components/ui/layout'
import { ListLoadError } from '#/components/ui/list-load-error'
import { NotFoundNotice } from '#/components/ui/not-found-notice'
import { RecordBodySkeleton } from '#/components/ui/page-skeleton'
import { TitleLoading } from '#/components/ui/title-loading'
import { useReportMissing } from '#/components/workspace/workspace-navigation'
import { t } from '#/copy'

interface RecordUnavailableProps {
  query: {
    isLoading: boolean
    isError: boolean
    error: Error | null
    refetch: () => void
  }

  /** The kind of thing, as it reads mid-sentence: "sample", "report". */
  what: string
  back: { to: LinkProps['to']; label: string }
}

/**
 * A whole record page while its record is loading, missing or unreadable. A
 * read that failed never says the record was not found.
 */
export function RecordUnavailablePage({
  trail,
  loading,
  missing,
  ...record
}: RecordUnavailableProps & {
  trail: readonly Crumb[]
  /** Read out while the record loads. */
  loading: string
  /** The page title once it is known that nothing is there. */
  missing: string
}) {
  const { query, what } = record

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <PageHeader
        trail={trail}
        title={
          query.isLoading ? (
            <TitleLoading label={loading} />
          ) : query.isError ? (
            `${what.charAt(0).toUpperCase()}${what.slice(1)}`
          ) : (
            missing
          )
        }
      />
      <RecordUnavailable {...record} />
    </div>
  )
}

export function RecordUnavailable({
  query,
  what,
  back,
}: RecordUnavailableProps) {
  useReportMissing(!query.isLoading)

  if (query.isLoading) return <RecordBodySkeleton />

  return (
    <div className="px-4 md:px-6" data-testid="record-unavailable">
      {query.isError ? (
        <ListLoadError
          error={query.error}
          list={t('settings.uiKit.recordUnavailable.this', { what })}
          onRetry={() => query.refetch()}
        />
      ) : (
        <NotFoundNotice
          what={what}
          action={
            <Button nativeButton={false} render={<Link to={back.to} />}>
              {back.label}
            </Button>
          }
        />
      )}
    </div>
  )
}
