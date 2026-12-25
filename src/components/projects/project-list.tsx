import { useMemo } from 'react'
import { Link } from '@tanstack/react-router'
import type { LinkProps } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { rich, t } from '#/copy'
import { EmptyState } from '#/components/ui/empty-state'
import { Notice } from '#/components/ui/alert'
import { Section } from '#/components/ui/layout'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { DataClientError } from '#/lib/data-client'
import { cn } from '#/lib/utils'
import { MobileList } from './mobile-list'
import type { MobileRow } from './mobile-list'
import type { IconName } from '#/components/icons'

export type ProjectListCol<T> = {
  key: string
  label: string

  hideLabel?: boolean
  align?: 'right'
  cell: (row: T) => React.ReactNode
  className?: string
}

export function ProjectList<T extends { key: string }>({
  title,
  count,
  action,
  cols,
  rows,
  mobile,
  empty,
  footer,
}: {
  title: string
  count?: React.ReactNode
  action?: React.ReactNode
  cols: ProjectListCol<T>[]
  rows: T[]
  mobile: MobileRow[]

  empty: {
    icon?: IconName
    title: string
    body: string
    action?: React.ReactNode
  }
  footer?: React.ReactNode
}) {
  // Keep the column objects while `cols` is the same array, so a cell that
  // holds its own state (an open menu) is not rebuilt by every parent render.
  const columns = useMemo<RegistryColumn<T>[]>(
    () =>
      cols.map((c) => ({
        id: c.key,
        header: c.hideLabel
          ? () => <span className="sr-only">{c.label}</span>
          : c.label,
        enableHiding: !c.hideLabel,
        cell: ({ row }) => c.cell(row.original),
        meta: {
          headerClassName: c.align === 'right' ? 'text-right' : undefined,
          cellClassName: cn(c.align === 'right' && 'text-right', c.className),
        },
      })),
    [cols],
  )

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 overflow-auto px-4 py-[22px] md:px-6">
      <Section title={title} count={count} action={action}>
        {rows.length ? (
          <>
            <MobileList
              className="-mx-4 border-t border-border md:hidden"
              label={title}
              rows={mobile}
            />
            <TableBox className="max-md:hidden">
              <RegistryGrid
                phoneRows={false}
                label={title}
                rows={rows}
                columns={columns}
                getRowId={(r) => r.key}
                selectable={false}
              />
            </TableBox>
          </>
        ) : (
          <EmptyState
            className="py-2"
            icon={empty.icon}
            title={empty.title}
            description={empty.body}
            action={empty.action}
          />
        )}
      </Section>
      {footer ? <div className="text-label text-fg-muted">{footer}</div> : null}
    </div>
  )
}

export function ProjectListOutOfRange({
  total,
  label,
  link,
}: {
  total: number
  label: string
  link: LinkProps
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-auto px-4 py-[22px] md:px-6">
      <Notice tone="info" title={t('projects.projectList.pastEnd.title')}>
        {rich('projects.projectList.pastEnd.body', {
          total,
          label,
          link: (text) => (
            <Link {...link} className="text-link">
              {text}
            </Link>
          ),
        })}
      </Notice>
    </div>
  )
}

export function ProjectListFailure({
  error,
  onRetry,
  what,
}: {
  error: unknown
  onRetry: () => void
  what: string
}) {
  const denied =
    error instanceof DataClientError &&
    (error.code === 'permission_denied' ||
      error.status === 401 ||
      error.status === 403)

  if (denied) {
    return (
      <Notice
        tone="info"
        icon="lock"
        title={t('projects.projectList.denied.title', { what })}
      >
        {t('projects.projectList.denied.body')}
      </Notice>
    )
  }

  return (
    <Notice
      tone="bad"
      title={t('projects.projectList.failed.title', { what })}
      action={
        <Button size="sm" onClick={onRetry}>
          {t('common.actions.tryAgain')}
        </Button>
      }
    >
      {t('projects.projectList.failed.body')}
    </Notice>
  )
}
