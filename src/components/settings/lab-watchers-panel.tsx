import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { z } from 'zod'

import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { SettingsBody } from '#/components/settings/settings-page'
import { useInstantSetting } from '#/components/settings/use-instant-setting'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { Checkbox } from '#/components/ui/checkbox'
import { Input, Field } from '#/components/ui/input'
import { Section } from '#/components/ui/layout'
import { Select } from '#/components/ui/select'
import { Skeleton } from '#/components/ui/skeleton'
import { toast } from '#/components/ui/sonner'
import { TableBox } from '#/components/ui/table'
import { Tooltip } from '#/components/ui/tooltip'
import { t } from '#/copy'
import { formatDate } from '#/lib/format-date'
import { requestShellRefresh } from '#/lib/shell-refresh'
import {
  WATCHERS,
  WATCHER_SCHEDULES,
  WATCHER_SCHEDULE_LABEL,
  fetchLabWatchers,
  runLabWatcherNow,
  setLabWatcher,
  watcherKeys,
} from '#/lib/lab-watchers'
import type {
  LabWatcherRow,
  WatcherMeta,
  WatcherSchedule,
} from '#/lib/lab-watchers'
import { notebookDataClient } from '#/lib/notebook-data'

const client = notebookDataClient

// Ids of rows drawn before the server has made them.
const PROVISIONAL = 'provisional-'

function messageOf(error: Error, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

export function LabWatchersPanel({ workspaceId }: { workspaceId: string }) {
  const queryClient = useQueryClient()

  const watchers = useQuery({
    queryKey: watcherKeys.watchers,
    queryFn: () => fetchLabWatchers(client),
    enabled: Boolean(workspaceId),
  })

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['lab-watchers'] })
    void queryClient.invalidateQueries({ queryKey: ['work-items'] })
    requestShellRefresh()
  }

  const save = useInstantSetting<
    LabWatcherRow[],
    {
      meta: WatcherMeta
      enabled: boolean
      schedule: WatcherSchedule
      param: number | null
    }
  >({
    queryKey: watcherKeys.watchers,
    // A watcher that has never been saved is drawn as a provisional row, which
    // the server's own row replaces when it answers.
    apply: (rows, input) => {
      const params =
        input.meta.param && input.param !== null
          ? { [input.meta.param.key]: input.param }
          : {}

      const exists = rows.some(
        (row) => row.project_id === null && row.kind === input.meta.kind,
      )

      if (!exists)
        return [
          ...rows,
          {
            id: `${PROVISIONAL}${input.meta.kind}`,
            workspace_id: workspaceId,
            kind: input.meta.kind,
            enabled: input.enabled,
            project_id: null,
            schedule: input.schedule,
            params,
            owner_user_id: '',
            last_run_at: null,
            last_found: null,
            next_run_at: '',
            created_at: '',
            updated_at: '',
          },
        ]

      return rows.map((row) =>
        row.project_id === null && row.kind === input.meta.kind
          ? { ...row, enabled: input.enabled, schedule: input.schedule, params }
          : row,
      )
    },
    save: (input) =>
      setLabWatcher(client, {
        workspaceId,
        kind: input.meta.kind,
        enabled: input.enabled,
        schedule: input.schedule,
        params:
          input.meta.param && input.param !== null
            ? { [input.meta.param.key]: input.param }
            : {},
      }),
    onSaved: () => {
      refresh()
      toast(t('agents.watchers.saved'))
    },
    describeError: (error) =>
      messageOf(error, t('agents.watchers.couldNotSave')),
  })

  const look = useMutation({
    mutationFn: (id: string) => runLabWatcherNow(client, id),
    onSuccess: (count) => {
      refresh()
      toast(t('agents.watchers.lookedToast', { count }))
    },
    onError: (error) =>
      toast.error(messageOf(error, t('agents.watchers.couldNotLook'))),
  })

  const byKind = new Map(
    (watchers.data ?? [])
      .filter((row) => row.project_id === null)
      .map((row) => [row.kind, row] as const),
  )

  const watcherColumns = watcherColumnsFor({
    looking: look.isPending,
    onSave: (meta, next) => save.run({ meta, ...next }),
    onLook: (id) => look.mutate(id),
  })

  return (
    <SettingsBody>
      <Section title={t('agents.watchers.reviews')}>
        {watchers.error ? (
          <ListLoadError
            list={t('common.lists.watchers')}
            error={watchers.error}
            onRetry={() => void watchers.refetch()}
            retrying={watchers.isFetching}
            inline
          />
        ) : watchers.isLoading ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <TableBox>
            <RegistryGrid
              label={t('agents.watchers.tableLabel')}
              rows={WATCHERS.map((meta) => ({
                id: meta.kind,
                meta,
                row: byKind.get(meta.kind) ?? null,
              }))}
              columns={watcherColumns}
              getRowId={(line) => line.id}
              keepColumns={WHAT_THE_LAB_SETS}
              selectable={false}
              sortable={false}
            />
          </TableBox>
        )}
      </Section>

      <div>
        <Button nativeButton={false} render={<Link to="/inbox" />}>
          {t('agents.watchers.findingsInInbox')}
        </Button>
      </div>
    </SettingsBody>
  )
}

interface WatcherLine {
  id: string
  meta: WatcherMeta
  row: LabWatcherRow | null
}

type WatcherNext = {
  enabled: boolean
  schedule: WatcherSchedule
  param: number | null
}

function watcherState(line: WatcherLine) {
  const { meta, row } = line
  const paramKey = meta.param?.key
  const stored = paramKey ? row?.params[paramKey] : undefined

  return {
    enabled: row?.enabled ?? false,
    schedule: row?.schedule ?? 'daily',
    param:
      z.number().safeParse(stored).data ?? meta.param?.defaultValue ?? null,
  }
}

/** The two columns a person changes here outlast the ones that only report. */
const WHAT_THE_LAB_SETS = ['setting', 'schedule']

function watcherColumnsFor({
  looking,
  onSave,
  onLook,
}: {
  looking: boolean
  onSave: (meta: WatcherMeta, next: WatcherNext) => void
  onLook: (id: string) => void
}): RegistryColumn<WatcherLine>[] {
  return [
    {
      id: 'on',
      header: t('agents.watchers.on'),
      size: 64,
      meta: { phone: 'control' },
      cell: ({ row }) => {
        const { meta } = row.original
        const { enabled, schedule, param } = watcherState(row.original)

        return (
          <Checkbox
            aria-label={meta.label}
            checked={enabled}
            onCheckedChange={(value) =>
              onSave(meta, { enabled: Boolean(value), schedule, param })
            }
          />
        )
      },
    },
    {
      id: 'watcher',
      header: t('agents.watchers.watcher'),
      meta: { phone: 'name' },
      cell: ({ row }) => {
        const { meta } = row.original

        return (
          <Tooltip content={meta.description}>
            <span className="block max-w-[34rem] truncate font-medium text-fg">
              {meta.label}
            </span>
          </Tooltip>
        )
      },
    },
    {
      id: 'setting',
      header: t('agents.watchers.setting'),
      cell: ({ row }) => {
        const { meta } = row.original
        const { enabled, schedule, param } = watcherState(row.original)

        if (!meta.param || !enabled) return null

        return (
          <Field
            label={meta.param.label}
            className="flex-row items-center gap-2 text-fg-muted"
          >
            <Input
              type="number"
              className="h-6 w-20"
              min={meta.param.min}
              max={meta.param.max}
              defaultValue={param ?? undefined}
              onBlur={(event) => {
                const next = Number(event.target.value)

                if (
                  Number.isFinite(next) &&
                  next >= (meta.param?.min ?? 1) &&
                  next <= (meta.param?.max ?? 365) &&
                  next !== param
                ) {
                  onSave(meta, { enabled, schedule, param: next })
                }
              }}
            />
            {meta.param.unit}
          </Field>
        )
      },
    },
    {
      id: 'schedule',
      header: t('agents.watchers.schedule'),
      size: 160,
      cell: ({ row }) => {
        const { meta } = row.original
        const { enabled, schedule, param } = watcherState(row.original)

        return (
          <Select
            size="sm"
            className="min-w-32"
            aria-label={`${meta.label}: ${t('agents.watchers.schedule')}`}
            value={schedule}
            onChange={(event) => {
              const selectedSchedule = WATCHER_SCHEDULES.find(
                (option) => option === event.target.value,
              )

              if (!selectedSchedule) return
              onSave(meta, { enabled, schedule: selectedSchedule, param })
            }}
          >
            {WATCHER_SCHEDULES.map((value) => (
              <option key={value} value={value}>
                {WATCHER_SCHEDULE_LABEL[value]}
              </option>
            ))}
          </Select>
        )
      },
    },
    {
      id: 'lastRun',
      header: t('agents.watchers.lastRun'),
      size: 180,
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {row.original.row?.last_run_at
            ? formatDate(row.original.row.last_run_at, { time: true })
            : t('agents.watchers.never')}
        </span>
      ),
    },
    {
      id: 'found',
      header: t('agents.watchers.found'),
      size: 96,
      cell: ({ row }) => row.original.row?.last_found ?? '',
    },
    {
      id: 'runNow',
      header: '',
      enableHiding: false,
      meta: { headerClassName: 'text-right', cellClassName: 'text-right' },
      cell: ({ row }) => {
        const watcher = row.original.row

        return watcher &&
          watcher.enabled &&
          !watcher.id.startsWith(PROVISIONAL) ? (
          <Button
            size="sm"
            disabled={looking}
            onClick={() => onLook(watcher.id)}
          >
            {looking
              ? t('agents.watchers.looking')
              : t('agents.watchers.runNow')}
          </Button>
        ) : null
      },
    },
  ]
}
