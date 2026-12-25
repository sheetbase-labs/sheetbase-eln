import { Fragment, useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Checkbox } from '#/components/ui/checkbox'
import { Input } from '#/components/ui/input'
import { Notice } from '#/components/ui/alert'
import { Tooltip } from '#/components/ui/tooltip'
import { useAutoSave } from './use-autosave'
import { PhoneAlerts } from './phone-alerts'
import { PluginChannels } from './plugin-channels'
import {
  Table,
  TableBody,
  TableBox,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { Section } from '#/components/ui/layout'
import {
  defaultPreferences,
  fetchNotificationPreferences,
  fetchNotificationTiming,
  notificationPreferencesQueryKeys,
  NOTIFICATION_EVENTS,
  NOTIFICATION_EVENT_LABELS,
  saveNotificationPreference,
  saveNotificationTiming,
} from '#/lib/notification-preferences'
import { emailStatusQueryKeys, fetchEmailStatusFn } from '#/lib/email-status'
import type { NotificationPreference } from '#/lib/notification-preferences'
import { useDisplayTimeZone } from '#/lib/display-time-zone'
import { t } from '#/copy'

function matchesPreference(
  before: NotificationPreference | undefined,
  row: NotificationPreference,
) {
  return (
    before?.inApp === row.inApp &&
    before.email === row.email &&
    before.digest === row.digest &&
    before.push === row.push
  )
}

interface NotificationDraft {
  rows: NotificationPreference[]
  quietStart: string | null
  quietEnd: string | null
  digestTime: string | null
}

function sameNotificationDraft(a: NotificationDraft, b: NotificationDraft) {
  const before = new Map(b.rows.map((row) => [row.eventType, row]))

  return (
    a.rows.every((row) => matchesPreference(before.get(row.eventType), row)) &&
    a.quietStart === b.quietStart &&
    a.quietEnd === b.quietEnd &&
    a.digestTime === b.digestTime
  )
}

const CHANNELS = [
  ['inApp', 'app', 'appHint'],
  ['email', 'email', 'emailHint'],
  ['push', 'phone', 'phoneHint'],
  ['digest', 'dailyDigest', 'digestHint'],
] as const

export function SettingsNotifications() {
  const queryClient = useQueryClient()

  const preferencesQuery = useQuery({
    queryKey: notificationPreferencesQueryKeys.preferences(),
    queryFn: () => fetchNotificationPreferences(),
  })

  const timingQuery = useQuery({
    queryKey: notificationPreferencesQueryKeys.timing(),
    queryFn: () => fetchNotificationTiming(),
  })

  const emailStatus = useQuery({
    queryKey: emailStatusQueryKeys.status(),
    queryFn: () => fetchEmailStatusFn(),
    staleTime: 5 * 60_000,
  })

  const [rows, setRows] = useState<NotificationPreference[]>(defaultPreferences)
  const [quietStart, setQuietStart] = useState<string | null>(null)
  const [quietEnd, setQuietEnd] = useState<string | null>(null)
  const [digestTime, setDigestTime] = useState<string | null>(null)

  useEffect(() => {
    if (preferencesQuery.data) setRows(preferencesQuery.data)
  }, [preferencesQuery.data])

  useEffect(() => {
    if (!timingQuery.data) return
    setQuietStart(timingQuery.data.quietHoursStart)
    setQuietEnd(timingQuery.data.quietHoursEnd)
    setDigestTime(timingQuery.data.digestTime)
  }, [timingQuery.data])

  const savedRows = preferencesQuery.data ?? defaultPreferences()
  const savedByEvent = new Map(savedRows.map((row) => [row.eventType, row]))

  const save = useMutation({
    mutationFn: async (next: NotificationDraft) => {
      const changed = next.rows.filter(
        (row) => !matchesPreference(savedByEvent.get(row.eventType), row),
      )

      await Promise.all([
        ...changed.map((row) => saveNotificationPreference(row)),
        saveNotificationTiming({
          quietHoursStart: next.quietStart,
          quietHoursEnd: next.quietEnd,
          digestTime: next.digestTime,
        }),
      ])
    },

    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({
          queryKey: notificationPreferencesQueryKeys.preferences(),
        }),
        queryClient.invalidateQueries({
          queryKey: notificationPreferencesQueryKeys.timing(),
        }),
      ]),
  })

  const draft = useMemo<NotificationDraft>(
    () => ({ rows, quietStart, quietEnd, digestTime }),
    [rows, quietStart, quietEnd, digestTime],
  )

  const savedDraft: NotificationDraft | undefined =
    preferencesQuery.data && timingQuery.data
      ? {
          rows: savedRows,
          quietStart: timingQuery.data.quietHoursStart,
          quietEnd: timingQuery.data.quietHoursEnd,
          digestTime: timingQuery.data.digestTime,
        }
      : undefined

  useAutoSave({
    draft,
    saved: savedDraft,
    equal: sameNotificationDraft,
    save: (next) => save.mutateAsync(next),
    restore: (value) => {
      setRows(value.rows)
      setQuietStart(value.quietStart)
      setQuietEnd(value.quietEnd)
      setDigestTime(value.digestTime)
    },
    message: t('settings.notifications.notificationSettingsSavedToast'),
  })

  const rowsByEvent = new Map(rows.map((row) => [row.eventType, row]))

  const groups = NOTIFICATION_EVENTS.reduce<
    Array<{ name: string; rows: NotificationPreference[] }>
  >((acc, event) => {
    const row = rowsByEvent.get(event.key)

    if (!row) return acc
    const last = acc.at(-1)

    if (last && last.name === event.group) last.rows.push(row)
    else acc.push({ name: event.group, rows: [row] })

    return acc
  }, [])

  const toggle = (
    eventType: NotificationPreference['eventType'],
    channel: 'inApp' | 'email' | 'digest' | 'push',
  ) => {
    setRows((current) =>
      current.map((row) =>
        row.eventType === eventType
          ? { ...row, [channel]: !row[channel] }
          : row,
      ),
    )
  }

  return (
    <>
      {emailStatus.data && !emailStatus.data.configured ? (
        <Notice tone="warn">{t('settings.notifications.emailNotSetUp')}</Notice>
      ) : null}

      <PhoneAlerts />

      <PluginChannels />

      <Section title={t('settings.notifications.eventsTitle')} wide>
        {/* The ticks stay near the event they belong to instead of across
            the whole pane. */}
        <TableBox className="max-w-[60rem] overflow-visible">
          <Table
            aria-label={t('settings.notifications.notificationChannelsAria')}
          >
            <TableHeader>
              <TableRow>
                <TableHead className="sticky top-0 z-10 rounded-tl-md first:pl-3">
                  {t('settings.notifications.event')}
                </TableHead>
                {CHANNELS.map(([channel, label, hint]) => (
                  <TableHead
                    key={channel}
                    className="sticky top-0 z-10 w-[120px] text-center last:rounded-tr-md max-md:w-11 max-md:whitespace-normal max-md:px-1"
                  >
                    <Tooltip content={t(`settings.notifications.${hint}`)}>
                      <span className="cursor-help underline decoration-dotted underline-offset-2">
                        {t(`settings.notifications.${label}`)}
                      </span>
                    </Tooltip>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map((group) => (
                <Fragment key={group.name}>
                  <TableRow>
                    <TableHead
                      scope="rowgroup"
                      colSpan={CHANNELS.length + 1}
                      className="border-border-subtle first:pl-3"
                    >
                      {group.name}
                    </TableHead>
                  </TableRow>
                  {group.rows.map((row) => (
                    <TableRow key={row.eventType}>
                      <TableCell className="whitespace-normal py-1 first:pl-3 max-md:pr-0">
                        {NOTIFICATION_EVENT_LABELS[row.eventType]}
                      </TableCell>
                      {CHANNELS.map(([channel]) => (
                        <TableCell
                          key={channel}
                          className="text-center max-md:px-1"
                        >
                          <Checkbox
                            aria-label={`${NOTIFICATION_EVENT_LABELS[row.eventType]} ${channel}`}
                            checked={row[channel]}
                            onCheckedChange={() =>
                              toggle(row.eventType, channel)
                            }
                          />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </TableBox>
      </Section>

      <NotificationTimingFields
        quietStart={quietStart}
        quietEnd={quietEnd}
        digestTime={digestTime}
        onQuietStartChange={setQuietStart}
        onQuietEndChange={setQuietEnd}
        onDigestTimeChange={setDigestTime}
      />
    </>
  )
}

function NotificationTimingFields({
  quietStart,
  quietEnd,
  digestTime,
  onQuietStartChange,
  onQuietEndChange,
  onDigestTimeChange,
}: {
  quietStart: string | null
  quietEnd: string | null
  digestTime: string | null
  onQuietStartChange: (value: string | null) => void
  onQuietEndChange: (value: string | null) => void
  onDigestTimeChange: (value: string | null) => void
}) {
  const zone = useDisplayTimeZone()

  return (
    <>
      <Section
        title={t('settings.notifications.quietHours')}
        description={t('settings.notifications.reviewsDueToday', { zone })}
      >
        <div className="flex flex-wrap items-center gap-2 text-body">
          <span className="text-fg-muted">
            {t('settings.notifications.holdEmailBetween')}
          </span>
          <Input
            type="time"
            aria-label={t('settings.notifications.quietHoursStartAria')}
            className="w-32"
            value={quietStart ?? ''}
            onChange={(event) => onQuietStartChange(event.target.value || null)}
          />
          <span className="text-fg-muted">and</span>
          <Input
            type="time"
            aria-label={t('settings.notifications.quietHoursEndAria')}
            className="w-32"
            value={quietEnd ?? ''}
            onChange={(event) => onQuietEndChange(event.target.value || null)}
          />
        </div>
      </Section>

      <Section
        title={t('settings.notifications.digest')}
        description={t('settings.notifications.digestGoesOut')}
      >
        <div className="flex flex-wrap items-center gap-2 text-body">
          <span className="text-fg-muted">
            {t('settings.notifications.send')}
          </span>
          <Input
            type="time"
            aria-label={t('settings.notifications.digestTimeAria')}
            className="w-32"
            value={digestTime ?? ''}
            onChange={(event) => onDigestTimeChange(event.target.value || null)}
          />
          <span className="text-fg-muted">
            {t('settings.notifications.everyDay', { zone })}
          </span>
        </div>
      </Section>
    </>
  )
}
