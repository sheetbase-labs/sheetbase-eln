import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import { cn } from '#/lib/utils'
import { t } from '#/copy'

export function Pager({
  page,
  pageCount,
  start,
  end,
  total,
  noun,
  linkFor,
}: {
  page: number
  pageCount: number

  start: number
  end: number
  total: number

  noun: string

  linkFor: (page: number) => LinkProps
}) {
  const linkClass = (disabled: boolean) =>
    cn('text-link', disabled && 'text-fg-faint')

  return (
    <nav
      aria-label={t('settings.uiKit.pager.paginationAria')}
      className="flex flex-wrap items-center gap-3"
    >
      <span>
        {t('settings.uiKit.pager.showing', { start, end, total, noun })}
      </span>
      <Link
        {...linkFor(Math.max(1, page - 1))}
        disabled={page <= 1}
        className={linkClass(page <= 1)}
      >
        {t('common.actions.previous')}
      </Link>
      <Link
        {...linkFor(Math.min(pageCount, page + 1))}
        disabled={page >= pageCount}
        className={linkClass(page >= pageCount)}
      >
        {t('common.actions.next')}
      </Link>
    </nav>
  )
}
