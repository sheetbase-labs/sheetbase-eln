import { t } from '#/copy'
import * as React from 'react'
import { PresenceStack } from '#/components/collaboration/presence-avatars'

import { cn } from '#/lib/utils'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/icons'

import { RecordHeaderIdentity } from './record-header-identity'
import { RecordHeaderMeta } from './record-header-meta'
import type { RecordHeaderContributor } from './record-header-meta'

export type { RecordHeaderContributor } from './record-header-meta'

export interface RecordHeaderProps {
  recordType: string
  title: string

  identifier?: string

  status?: React.ReactNode

  phase?: React.ReactNode

  owner?: { name: string; initials?: string }

  updatedAt?: React.ReactNode

  contributors?: RecordHeaderContributor[]

  tags?: React.ReactNode

  starred?: boolean
  onToggleStar?: () => void

  actions?: React.ReactNode

  menu?: React.ReactNode
  className?: string
}

export function RecordHeader({
  recordType,
  title,
  identifier,
  status,
  phase,
  owner,
  updatedAt,
  contributors,
  tags,
  starred,
  onToggleStar,
  actions,
  menu,
  className,
}: RecordHeaderProps) {
  return (
    <header className={cn('space-y-3', className)}>
      <RecordHeaderIdentity
        recordType={recordType}
        identifier={identifier}
        status={status}
        phase={phase}
      />

      <div className="flex items-start gap-3">
        <h1 className="min-w-0 flex-1 truncate text-2xl font-semibold tracking-tight">
          {title}
        </h1>
        {onToggleStar ? (
          <Button
            variant="quiet"
            size="icon"
            aria-label={
              starred
                ? t('notebook.recordHeader.ariaLabel')
                : t('notebook.recordHeader.starRecordAriaLabel')
            }
            aria-pressed={starred}
            onClick={onToggleStar}
          >
            <Icon
              name="star"
              className={cn('size-4', starred && 'fill-current text-primary')}
            />
          </Button>
        ) : null}
        <PresenceStack />
        {actions}
        {menu ?? (
          <Button
            variant="quiet"
            size="icon"
            aria-label={t('notebook.recordHeader.moreActionsAriaLabel')}
            disabled
          >
            <Icon name="more" size={16} />
          </Button>
        )}
      </div>

      <RecordHeaderMeta
        owner={owner}
        updatedAt={updatedAt}
        contributors={contributors}
        tags={tags}
      />
    </header>
  )
}

export { Badge as RecordHeaderBadge }
