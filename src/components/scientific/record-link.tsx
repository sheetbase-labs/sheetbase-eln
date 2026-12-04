import { t } from '#/copy'
import * as React from 'react'

import { Icon } from '#/components/icons'
import type { IconName } from '#/components/icons'
import { Row } from '#/components/ui/row'
import type { RowDensity } from '#/components/ui/row'
import { cn } from '#/lib/utils'

export type RecordLinkState =
  'available' | 'archived' | 'missing' | 'deleted' | 'permission-restricted'

export interface RecordLinkProps {
  to?: string

  type: string
  title: string
  meta?: string
  icon?: IconName
  state?: RecordLinkState

  actions?: React.ReactNode

  density?: RowDensity

  detail?: string

  typeInMeta?: boolean
  className?: string
}

const stateMeta: Record<
  Exclude<RecordLinkState, 'available'>,
  {
    icon: (compact: boolean) => React.ReactNode
    label: string
    className: string
  }
> = {
  archived: {
    icon: (compact) => (
      <Icon name="archive" className={compact ? 'size-3' : 'size-4'} />
    ),
    label: t('notebook.recordLink.label'),
    className: 'text-fg-muted',
  },
  missing: {
    icon: (compact) => (
      <Icon name="fileWarning" className={compact ? 'size-3' : 'size-4'} />
    ),
    label: t('notebook.recordLink.unavailableLabel'),
    className: 'text-fg-muted',
  },
  deleted: {
    icon: (compact) => (
      <Icon name="trash" className={compact ? 'size-3' : 'size-4'} />
    ),
    label: t('notebook.recordLink.deletedLabel'),
    className: 'text-fg-muted line-through',
  },
  'permission-restricted': {
    icon: (compact) => (
      <Icon name="lock" className={compact ? 'size-3' : 'size-4'} />
    ),
    label: t('notebook.recordLink.permissionRestrictedLabel'),
    className: 'text-fg-muted',
  },
}

function rowMeta(
  type: string,
  meta: string | undefined,
  typeInMeta: boolean,
): string | undefined {
  if (!typeInMeta) return meta

  return [type, meta].filter(Boolean).join(' · ')
}

export function RecordLink({
  to,
  type,
  title,
  meta,
  icon = 'link',
  state = 'available',
  actions,
  density = 'card',
  detail,
  typeInMeta = false,
  className,
}: RecordLinkProps) {
  const unavailable = state !== 'available'
  const stateInfo = unavailable ? stateMeta[state] : null
  const compact = density === 'list'

  return (
    <Row
      to={unavailable ? undefined : to}
      density={density}
      detail={detail}
      className={cn('group', className)}
      aria-label={`${type}: ${title}`}
      leading={
        <span
          className={cn(
            'flex shrink-0 items-center justify-center rounded-md',
            compact ? 'size-6' : 'size-8',
            unavailable
              ? 'bg-surface-muted text-fg-muted'
              : 'bg-primary/10 text-primary-text',
          )}
        >
          {stateInfo ? (
            stateInfo.icon(compact)
          ) : (
            <Icon name={icon} className={compact ? 'size-3' : 'size-4'} />
          )}
        </span>
      }
      kind={typeInMeta ? undefined : type}
      title={<span className={stateInfo?.className}>{title}</span>}
      meta={stateInfo ? stateInfo.label : rowMeta(type, meta, typeInMeta)}
      trailing={
        <>
          {actions ? (
            <span
              className="flex shrink-0 items-center gap-0.5"
              onClick={(e) => e.stopPropagation()}
            >
              {actions}
            </span>
          ) : null}
          {!unavailable && to ? (
            <Icon
              name="arrowUpRight"
              className={cn(
                'shrink-0 text-fg-muted opacity-0 transition-opacity group-hover:opacity-100',
                compact ? 'size-3.5' : 'size-4',
              )}
            />
          ) : null}
        </>
      }
    />
  )
}
