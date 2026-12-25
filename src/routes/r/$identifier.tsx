import { useEffect } from 'react'
import {
  Link,
  createFileRoute,
  redirect,
  useNavigate,
} from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { ListLoadError } from '#/components/ui/list-load-error'
import { PageHeader } from '#/components/ui/layout'
import { RecordBodySkeleton } from '#/components/ui/page-skeleton'
import { EmptyState } from '#/components/ui/empty-state'
import { notebookDataClient } from '#/lib/notebook-data'
import {
  resolveObjectByIdentifier,
  resolvedObjectPath,
} from '#/lib/object-resolver'
import { signInRedirect } from '#/lib/sign-in-redirect'
import { t } from '#/copy'

export const Route = createFileRoute('/r/$identifier')({
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) throw redirect(signInRedirect(location))

    return { context }
  },
  component: ResolveIdentifierRoute,
})

function ResolveIdentifierRoute() {
  const { identifier } = Route.useParams()
  const navigate = useNavigate()

  const lookup = useQuery({
    queryKey: ['ui-port', 'object-by-identifier', identifier],
    queryFn: () => resolveObjectByIdentifier(notebookDataClient, identifier),
  })

  const found = lookup.data
  const destination = found ? resolvedObjectPath(found) : null
  useEffect(() => {
    if (!destination) return

    void navigate({ href: destination, replace: true })
  }, [destination, navigate])

  const looking = lookup.isPending || destination !== null

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader title={<span className="num">{identifier}</span>} />
      {lookup.isError ? (
        <ListLoadError
          list={t('projects.resolveCode.what')}
          error={lookup.error}
          onRetry={() => void lookup.refetch()}
          retrying={lookup.isFetching}
        />
      ) : looking ? (
        <div role="status">
          <span className="sr-only">
            {t('projects.resolveCode.looking', { identifier })}
          </span>
          <RecordBodySkeleton />
        </div>
      ) : (
        <EmptyState
          icon="search"
          title={t('projects.resolveCode.none.title')}
          description={t('projects.resolveCode.none.body')}
          action={
            <Button
              nativeButton={false}
              render={<Link to="/search" search={{}} />}
            >
              {t('projects.resolveCode.none.search')}
            </Button>
          }
        />
      )}
    </div>
  )
}
