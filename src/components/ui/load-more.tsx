import { useEffect, useRef } from 'react'

import { Button } from './button'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

const PRELOAD_MARGIN_PX = 480

export function LoadMore({
  label,
  hasMore,
  loading = false,
  error,
  onLoadMore,
  className,
}: {
  label: string
  hasMore: boolean
  loading?: boolean

  error?: React.ReactNode
  onLoadMore: () => void
  className?: string
}) {
  const failed = error != null
  const tail = useRef<HTMLDivElement>(null)
  const canWatch = typeof IntersectionObserver !== 'undefined'
  const onLoadMoreRef = useRef(onLoadMore)

  useEffect(() => {
    onLoadMoreRef.current = onLoadMore
  })

  useEffect(() => {
    const el = tail.current

    if (!el || !canWatch || !hasMore || loading || failed) return

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          onLoadMoreRef.current()
      },
      { rootMargin: `0px 0px ${PRELOAD_MARGIN_PX}px 0px` },
    )

    observer.observe(el)

    return () => observer.disconnect()
  }, [canWatch, hasMore, loading, failed])

  if (!failed && !hasMore) return null

  return (
    <nav
      aria-label={label}
      className={cn('flex flex-wrap items-center gap-3', className)}
    >
      {failed ? (
        <>
          <span role="alert" className="text-label text-danger-text">
            {error}
          </span>
          <Button size="sm" disabled={loading} onClick={onLoadMore}>
            {t('common.actions.tryAgain')}
          </Button>
        </>
      ) : canWatch ? (
        <div ref={tail} className="min-h-6 text-label text-fg-muted">
          {loading ? t('common.states.loading') : null}
        </div>
      ) : (
        <Button size="sm" disabled={loading} onClick={onLoadMore}>
          {loading
            ? t('common.states.loading')
            : t('settings.uiKit.loadMore.loadMore')}
        </Button>
      )}
    </nav>
  )
}
