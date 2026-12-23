'use client'

import { t } from '#/copy'
import { Icon } from '#/components/icons'

import { cn } from '#/lib/utils'
import { Button } from '#/components/ui/button'
import { Spinner } from '#/components/ui/spinner'
import { formatClockTime } from './offline-edit-model'
import { Banner } from '#/components/ui/alert'

export interface OfflineBannerProps {
  offline: boolean

  lastSyncedAt?: string | null

  unsyncedCount?: number
  onRetry?: () => void

  offlineEditingAllowed?: boolean

  retrying?: boolean
  className?: string
}

export function OfflineBanner({
  offline,
  lastSyncedAt = null,
  unsyncedCount = 0,
  onRetry,
  retrying = false,
  offlineEditingAllowed = true,
  className,
}: OfflineBannerProps) {
  if (!offline) return null

  const syncNote = lastSyncedAt
    ? t('notebook.offlineBanner.lastSyncedClocktime', {
        clockTime: formatClockTime(lastSyncedAt),
      })
    : t('notebook.offlineBanner.notSyncedYetOn')

  const pending =
    unsyncedCount > 0
      ? t('notebook.offlineBanner.unsyncedChanges', { count: unsyncedCount })
      : null

  return (
    <Banner
      tone="warn"
      icon="wifiOff"
      data-offline-banner
      className={cn('px-4 text-warning-text md:px-6', className)}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <span className="text-fg">
          <b className="font-semibold">
            {t('notebook.offlineBanner.youReOffline')}
          </b>{' '}
          {offlineEditingAllowed
            ? t('notebook.offlineBanner.keepWorkingEditsAre')
            : t('notebook.offlineBanner.offlineEditingIsTurned')}
        </span>
        <span className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1">
          {pending ? <span data-offline-pending>{pending}</span> : null}
          <span data-offline-last-sync className="text-fg-muted">
            {syncNote}
          </span>
          {onRetry ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={onRetry}
              disabled={retrying}
              data-offline-retry
            >
              {retrying ? (
                <Spinner size={12} />
              ) : (
                <Icon name="refresh" className="size-3" aria-hidden="true" />
              )}
              {retrying
                ? t('common.states.retrying')
                : t('notebook.offlineBanner.retryNow')}
            </Button>
          ) : null}
        </span>
      </div>
    </Banner>
  )
}

export function OfflineCapabilitiesNote({ className }: { className?: string }) {
  return (
    <div
      data-offline-capabilities
      className={cn(
        'max-w-[680px] space-y-1 rounded-md bg-surface-muted px-3 py-2.5 text-label',
        className,
      )}
    >
      <p className="font-medium text-fg">
        {t('notebook.offlineBanner.availableOffline')}
      </p>
      <p className="text-fg-muted">
        {t('notebook.offlineBanner.editingTextAndSheet')}
      </p>
      <p className="pt-1 font-medium text-fg">
        {t('notebook.offlineBanner.needsAConnection')}
      </p>
      <p className="text-fg-muted">
        {t('notebook.offlineBanner.importsReRunningAnalyses')}
      </p>
    </div>
  )
}
