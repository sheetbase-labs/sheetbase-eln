import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogHeader,
  DialogTrigger,
} from '#/components/ui/dialog'
import { ObjectHistoryTimeline } from './object-history-timeline'
import { auditHistoryDataClient, fetchAuditEvents } from '#/lib/audit-history'
import type { AuditEventsFilter } from '#/lib/audit-history'
import { DataClientError } from '#/lib/data-client'
import { t } from '#/copy'

const FIRST_PAGE: number | undefined = undefined

export function ObjectHistoryDialog({
  objectId,
  objectLabel,
  triggerLabel = t('projects.objectHistoryDialog.trigger'),
  inline,
  open: openProp,
  onOpenChange,
}: {
  objectId: string

  objectLabel: string
  triggerLabel?: string

  inline?: { text: string; label: string }

  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [ownOpen, setOwnOpen] = useState(false)
  const controlled = openProp !== undefined
  const open = controlled ? openProp : ownOpen
  const setOpen = controlled ? (onOpenChange ?? (() => {})) : setOwnOpen

  const historyQuery = useInfiniteQuery({
    queryKey: ['audit-events', 'object', objectId],
    initialPageParam: FIRST_PAGE,
    queryFn: ({ pageParam }) => {
      const filter: AuditEventsFilter = { object: objectId, limit: 50 }

      if (pageParam !== undefined) filter.beforeSequence = pageParam

      return fetchAuditEvents(auditHistoryDataClient, filter)
    },
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined,
    enabled: open,
  })

  const events = historyQuery.data?.pages.flatMap((page) => page.events) ?? []

  const denied =
    historyQuery.error instanceof DataClientError &&
    (historyQuery.error.code === 'permission_denied' ||
      historyQuery.error.code === 'unauthenticated')

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {controlled ? null : inline ? (
        <DialogTrigger
          nativeButton={false}
          render={<span />}
          aria-label={inline.label}
          className="cursor-pointer rounded-sm text-left underline decoration-border underline-offset-2 hover:text-link hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          {inline.text}
        </DialogTrigger>
      ) : (
        <DialogTrigger
          render={<Button size="sm" variant="secondary" icon="clock" />}
        >
          {triggerLabel}
        </DialogTrigger>
      )}
      <DialogContent className="max-w-xl">
        <DialogHeader
          title={t('projects.objectHistoryDialog.title', {
            label: objectLabel,
          })}
          description={t('projects.objectHistoryDialog.description', {
            label: objectLabel.toLowerCase(),
          })}
        />
        <DialogBody className="max-h-[60vh] overflow-y-auto pr-1">
          <ObjectHistoryTimeline
            events={events}
            loading={historyQuery.isLoading}
            error={
              historyQuery.isError
                ? denied
                  ? t('projects.objectHistoryDialog.unavailable', {
                      label: objectLabel.toLowerCase(),
                    })
                  : t('projects.objectHistoryDialog.loadFailed')
                : null
            }
            hasMore={Boolean(historyQuery.hasNextPage)}
            onLoadMore={() => void historyQuery.fetchNextPage()}
            loadingMore={historyQuery.isFetchingNextPage}
            maxHeight="52vh"
          />
        </DialogBody>
      </DialogContent>
    </Dialog>
  )
}
