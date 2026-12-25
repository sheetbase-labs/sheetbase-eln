import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import type { Crumb } from '#/components/ui/breadcrumb'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { PageHeader } from '#/components/ui/layout'
import { useReportMissing } from '#/components/workspace/workspace-navigation'
import { t } from '#/copy'

/** Below a header that already says what was not found. */
export function NotFoundNotice({
  what,
  action,
}: {
  /** The kind of thing, as it reads mid-sentence: "sample", "report". */
  what: string

  action?: React.ReactNode
}) {
  return (
    <EmptyState
      icon="search"
      title={t('settings.uiKit.notFoundNotice.title')}
      description={t('settings.uiKit.notFoundNotice.body', { what })}
      action={action}
    />
  )
}

/** A whole page for an address that leads to nothing. */
export function NotFoundPage({
  title,
  what,
  trail,
  back,
}: {
  title: string
  what: string
  trail?: readonly Crumb[]
  back: { to: LinkProps['to']; label: string }
}) {
  useReportMissing(true)

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader trail={trail} title={title} />
      <div className="px-4 md:px-6">
        <NotFoundNotice
          what={what}
          action={
            <Button nativeButton={false} render={<Link to={back.to} />}>
              {back.label}
            </Button>
          }
        />
      </div>
    </div>
  )
}
