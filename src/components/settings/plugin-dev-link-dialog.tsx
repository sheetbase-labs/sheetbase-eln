import { formatDate } from '#/lib/format-date'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { CodeBlock } from '#/components/ui/code-block'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Select } from '#/components/ui/select'
import { Skeleton } from '#/components/ui/skeleton'
import { Status } from '#/components/ui/status'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import {
  devLinkQueryKey,
  getDevLink,
  setDevLink,
} from '#/lib/extensions/dev-link-client'
import { extensionQueryKeys } from '#/lib/extensions/client'

const CHOICES = [
  { hours: 1, label: () => t('plugins.admin.devLink.oneHour') },
  { hours: 4, label: () => t('plugins.admin.devLink.fourHours') },
  { hours: 24, label: () => t('plugins.admin.devLink.oneDay') },
  { hours: 168, label: () => t('plugins.admin.devLink.oneWeek') },
] as const

const formatTime = (iso: string) => formatDate(iso, { time: true })

function DevCommand() {
  const [origin, setOrigin] = useState('https://your-sheetbase.example')

  useEffect(() => setOrigin(window.location.origin), [])

  return (
    <CodeBlock
      label={t('plugins.admin.devLink.commandLabel')}
      language="sh"
      code={`export SHEETBASE_TOKEN=…\nsheetbase-plugin dev my-plugin \\\n  --to ${origin}`}
    />
  )
}

function LinkState({
  on,
  expiresAt,
  hours,
  onHours,
}: {
  on: boolean
  expiresAt: string | null
  hours: number
  onHours: (hours: number) => void
}) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Status tone={on ? 'ok' : 'none'}>
          {on && expiresAt
            ? t('plugins.admin.devLink.on', {
                time: formatTime(expiresAt),
              })
            : t('plugins.admin.devLink.off')}
        </Status>
        {!on ? (
          <label className="ml-auto flex items-center gap-2 text-label text-fg-secondary">
            {t('plugins.admin.devLink.hours')}
            <Select
              size="sm"
              value={String(hours)}
              onChange={(event) => onHours(Number(event.target.value))}
            >
              {CHOICES.map((choice) => (
                <option key={choice.hours} value={choice.hours}>
                  {choice.label()}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
      </div>
      <Notice tone="warn">{t('plugins.admin.devLink.risk')}</Notice>
      <p className="text-label text-fg-secondary">
        {t('plugins.admin.devLink.tokenHint')}
      </p>
      <DevCommand />
    </>
  )
}

export function PluginDevLinkDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [hours, setHours] = useState(24)

  const link = useQuery({
    queryKey: devLinkQueryKey,
    queryFn: getDevLink,
    enabled: open,
  })

  const change = useMutation({
    mutationFn: (on: boolean) =>
      setDevLink(on ? { enabled: true, hours } : { enabled: false }),
    onSuccess: async (answer) => {
      queryClient.setQueryData(devLinkQueryKey, answer)
      await queryClient.invalidateQueries({
        queryKey: extensionQueryKeys.extensions,
      })
      toast(
        answer.link.enabled
          ? t('plugins.admin.devLink.turnedOn')
          : t('plugins.admin.devLink.turnedOff'),
      )
    },
    onError: () => toast.error(t('plugins.admin.devLink.failed')),
  })

  const state = link.data?.link
  const on = state?.enabled === true

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(560px,calc(100vw-32px))]">
        <DialogHeader
          title={t('plugins.admin.devLink.title')}
          description={t('plugins.admin.devLink.intro')}
        />
        <DialogBody className="space-y-4">
          {link.isLoading ? (
            <Skeleton className="h-16 w-full" />
          ) : link.isError ? (
            <Notice tone="bad">{t('plugins.admin.devLink.loadError')}</Notice>
          ) : link.data?.available === false ? (
            <Notice tone="warn">
              {t('plugins.admin.devLink.unavailable')}
            </Notice>
          ) : (
            <LinkState
              on={on}
              expiresAt={state?.expiresAt ?? null}
              hours={hours}
              onHours={setHours}
            />
          )}
        </DialogBody>
        <DialogFooter>
          <Button
            type="button"
            variant={on ? 'secondary' : 'primary'}
            disabled={
              link.isLoading ||
              link.isError ||
              link.data?.available === false ||
              change.isPending
            }
            onClick={() => change.mutate(!on)}
          >
            {on
              ? t('plugins.admin.devLink.turnOff')
              : t('plugins.admin.devLink.turnOn')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
