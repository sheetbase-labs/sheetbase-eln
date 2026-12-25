import * as React from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import { Icon } from '#/components/icons'
import { toast } from '#/components/ui/sonner'
import { refusalReason } from '#/lib/refusal-reason'
import { cn } from '#/lib/utils'
import { recordPath } from '#/lib/navigation'
import {
  endStepTimer,
  fetchMyStepTimers,
  finishedTimers,
  formatCountdown,
  formatDuration,
  nextEndInMs,
  remainingMs,
  startStepTimer,
  stepTimerQueryKeys,
} from '#/lib/step-timers'
import type { StepTimer } from '#/lib/step-timers'
import {
  alertTimerFinished,
  claimAlert,
  notificationPermission,
  prepareTimerAlerts,
} from '#/lib/step-timer-alert'
import { useWakeLock } from '#/lib/pwa/wake-lock'
import { Card } from '#/components/ui/card'

export function useStepTimers(enabled = true) {
  return useQuery({
    queryKey: stepTimerQueryKeys.all,
    queryFn: () => fetchMyStepTimers(),
    enabled,

    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    staleTime: 10_000,
  })
}

function useNow(active: boolean): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 1000)

    const onVisible = () => setNow(Date.now())
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [active])

  return now
}

const StepTimersPreviewContext = React.createContext(false)

export function StepTimersPreview({ children }: { children: React.ReactNode }) {
  return (
    <StepTimersPreviewContext.Provider value>
      {children}
    </StepTimersPreviewContext.Provider>
  )
}

function useTimerActions() {
  const queryClient = useQueryClient()

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: stepTimerQueryKeys.all })

  const start = useMutation({
    mutationFn: async ({
      blockId,
      itemId,
    }: {
      blockId: string
      itemId?: string
    }) => {
      await prepareTimerAlerts()

      return startStepTimer(blockId, undefined, undefined, itemId)
    },
    onSuccess: refresh,
    onError: (error) =>
      toast.error(refusalReason(error, t('notebook.stepTimers.couldNotStart'))),
  })

  const end = useMutation({
    mutationFn: (timerId: string) => endStepTimer(timerId),
    onSuccess: refresh,
    onError: (error) =>
      toast.error(refusalReason(error, t('notebook.stepTimers.couldNotStop'))),
  })

  return { start, end }
}

export function StepTimerControl({
  blockId,
  itemId,
  durationSeconds,
  className,
}: {
  blockId: string

  itemId?: string
  durationSeconds: number
  className?: string
}) {
  const preview = React.useContext(StepTimersPreviewContext)
  const timers = useStepTimers(!preview)
  const { start, end } = useTimerActions()

  const timer = timers.data?.find(
    (candidate) =>
      candidate.blockId === blockId &&
      (candidate.itemId ?? '') === (itemId ?? ''),
  )

  const now = useNow(Boolean(timer))
  const length = formatDuration(durationSeconds)
  const left = timer ? remainingMs(timer, now) : 0
  const done = Boolean(timer) && left === 0

  if (preview) {
    return (
      <p
        className={cn(
          'inline-flex items-center gap-1.5 text-caption text-fg-muted',
          className,
        )}
        data-testid="step-timer-preview"
      >
        <Icon name="clock" size={12} />
        {t('notebook.stepTimers.runsFor', { length })}
      </p>
    )
  }

  return (
    <div
      className={cn('flex flex-wrap items-center gap-2', className)}
      data-testid="step-timer"
      data-keep-preview

      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {!timer ? (
        <Button
          size="sm"
          icon="clock"
          disabled={start.isPending}
          onClick={() => start.mutate({ blockId, itemId })}
        >
          {t('notebook.stepTimers.startFor', { length })}
        </Button>
      ) : done ? (
        <>
          <span
            role="status"
            className="inline-flex items-center gap-1.5 text-prose font-medium text-success-text"
          >
            <Icon name="check" size={14} />
            {t('notebook.stepTimers.finished')}
          </span>
          <Button
            size="sm"
            disabled={start.isPending}
            onClick={() => start.mutate({ blockId, itemId })}
          >
            {t('notebook.stepTimers.restart')}
          </Button>
          <Button
            size="sm"
            variant="quiet"
            disabled={end.isPending}
            onClick={() => end.mutate(timer.id)}
          >
            {t('notebook.stepTimers.dismiss')}
          </Button>
        </>
      ) : (
        <>
          <span className="inline-flex items-center gap-1.5 text-prose tabular-nums">
            <Icon name="clock" size={14} className="text-fg-muted" />
            <span className="font-medium">
              {t('notebook.stepTimers.timeLeft', {
                time: formatCountdown(left),
              })}
            </span>
          </span>
          <Button
            size="sm"
            variant="quiet"
            disabled={end.isPending}
            onClick={() => end.mutate(timer.id)}
          >
            {t('notebook.stepTimers.stop')}
          </Button>
        </>
      )}
      {timer && notificationPermission() === 'denied' ? (
        <span className="text-caption text-fg-muted">
          {t('notebook.stepTimers.alertsBlocked')}
        </span>
      ) : null}
    </div>
  )
}

export function StepTimersHost() {
  const timers = useStepTimers()
  const { end } = useTimerActions()
  const list = timers.data ?? []
  const now = useNow(list.length > 0)

  const queryClient = useQueryClient()
  const nextMs = nextEndInMs(list, now)
  React.useEffect(() => {
    if (nextMs === null) return

    const id = window.setTimeout(
      () =>
        void queryClient.invalidateQueries({
          queryKey: stepTimerQueryKeys.all,
        }),
      Math.min(nextMs + 250, 2_000_000_000),
    )

    return () => window.clearTimeout(id)
  }, [nextMs, queryClient])

  const finished = finishedTimers(list, now)
  React.useEffect(() => {
    for (const timer of finished) {
      if (!claimAlert(timer.id)) continue
      void alertTimerFinished(timer.id, timer.label, recordPath(timer.recordId))
    }
  }, [finished])

  useWakeLock(list.some((timer) => remainingMs(timer, now) > 0))

  const soonest = list
    .filter((timer) => remainingMs(timer, now) > 0)
    .sort((a, b) => remainingMs(a, now) - remainingMs(b, now))
    .at(0)

  React.useEffect(() => {
    if (!soonest) return
    const base = document.title.replace(/^[\d:]+ · /, '')
    document.title = `${formatCountdown(remainingMs(soonest, now))} · ${base}`

    return () => {
      document.title = base
    }
  })

  if (list.length === 0) return null

  return (
    <section
      aria-label={t('notebook.stepTimers.tray.ariaLabel')}
      className="pointer-events-none fixed bottom-10 left-3 z-40 flex max-w-[calc(100vw-1.5rem)] flex-col gap-2 max-md:bottom-20"
    >
      {list.map((timer) => (
        <TrayTimer
          key={timer.id}
          timer={timer}
          now={now}
          onDismiss={() => end.mutate(timer.id)}
        />
      ))}
    </section>
  )
}

function TrayTimer({
  timer,
  now,
  onDismiss,
}: {
  timer: StepTimer
  now: number
  onDismiss: () => void
}) {
  const left = remainingMs(timer, now)
  const done = left === 0

  return (
    <Card
      padding="sm"
      className={cn(
        'pointer-events-auto flex w-72 max-w-full items-center gap-3 shadow-lg',
        done && 'border-success',
      )}
    >
      <Icon
        name={done ? 'check' : 'clock'}
        size={16}
        className={done ? 'text-success-text' : 'text-fg-muted'}
      />
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'text-prose font-semibold tabular-nums',
            done && 'text-success-text',
          )}
        >
          {done
            ? t('notebook.stepTimers.finishedTitle')
            : t('notebook.stepTimers.timeLeft', {
                time: formatCountdown(left),
              })}
        </p>
        <Link
          to={recordPath(timer.recordId)}
          title={t('notebook.stepTimers.tray.openStep')}
          className="block truncate text-caption text-fg-muted hover:text-fg"
        >
          {timer.label}
        </Link>
      </div>
      <Button size="sm" variant="quiet" onClick={onDismiss}>
        {done
          ? t('notebook.stepTimers.dismiss')
          : t('notebook.stepTimers.stop')}
      </Button>
    </Card>
  )
}
