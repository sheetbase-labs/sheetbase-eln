import { t } from '#/copy'
import * as React from 'react'
import { Icon } from '#/components/icons'

import { cn } from '#/lib/utils'
import { Spinner } from '#/components/ui/spinner'
import { Tooltip } from '#/components/ui/tooltip'
import type { LiveStatus } from '#/lib/live-events'
import { Button } from '#/components/ui/button'

const STATUS_META: Record<
  LiveStatus['status'],
  { label: string; dot: string; icon: React.ReactNode; tip: string }
> = {
  live: {
    label: t('notebook.connectionStatus.label'),
    dot: 'bg-success',
    icon: (
      <Icon
        name="wifi"
        className="size-3 text-success-text"
        aria-hidden="true"
      />
    ),
    tip: t('notebook.connectionStatus.tipLive'),
  },
  connecting: {
    label: t('notebook.connectionStatus.labelConnecting'),
    dot: 'bg-fg-muted',
    icon: <Spinner size={12} className="text-fg-muted" />,
    tip: t('notebook.connectionStatus.tipConnecting'),
  },
  reconnecting: {
    label: t('notebook.connectionStatus.labelReconnecting'),
    dot: 'bg-warning',
    icon: <Spinner size={12} className="text-warning-text" />,
    tip: t('notebook.connectionStatus.tipReconnecting'),
  },
  offline: {
    label: t('notebook.connectionStatus.labelOffline'),
    dot: 'bg-danger',
    icon: (
      <Icon
        name="wifiOff"
        className="size-3 text-danger-text"
        aria-hidden="true"
      />
    ),
    tip: t('notebook.connectionStatus.tipOffline'),
  },
}

export interface ConnectionStatusProps {
  status: LiveStatus['status']

  lastAppliedSeq?: number
  className?: string
}

export function ConnectionStatus({
  status,
  lastAppliedSeq,
  className,
}: ConnectionStatusProps) {
  const meta = STATUS_META[status]

  const seqNote =
    lastAppliedSeq !== undefined && lastAppliedSeq > 0
      ? ` ${t('notebook.connectionStatus.caughtUp', { seq: lastAppliedSeq })}`
      : ''

  return (
    <Tooltip content={`${meta.tip}${seqNote}`}>
      <Button
        type="button"
        variant="quiet"
        className={cn(
          'h-8 px-2 text-label font-normal text-fg-muted',
          className,
        )}
        aria-label={t('notebook.connectionStatus.ariaLabel', {
          label: meta.label,
        })}
        aria-live="polite"
      >
        <span
          className={cn('size-1.5 rounded-full', meta.dot)}
          aria-hidden="true"
        />
        {meta.icon}
        <span className="hidden sm:inline">{meta.label}</span>
      </Button>
    </Tooltip>
  )
}
