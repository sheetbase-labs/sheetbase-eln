import { useState } from 'react'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { t } from '#/copy'
import { Button } from '#/components/ui/button'
import { Muted } from '#/components/ui/layout'
import { Notice } from '#/components/ui/alert'
import { toast } from '#/components/ui/sonner'
import { Status } from '#/components/ui/status'
import { webhookKey, webhookRequest } from './webhook-state'
import { Card } from '#/components/ui/card'

export function WebhookCard({ definitionId }: { definitionId: string }) {
  const queryClient = useQueryClient()
  const [issued, setIssued] = useState<string | null>(null)

  const state = useQuery({
    queryKey: webhookKey(definitionId),
    queryFn: () => webhookRequest(definitionId, 'GET'),
  })

  const change = useMutation({
    mutationFn: (action: 'rotate' | 'disable') =>
      webhookRequest(definitionId, 'PUT', action),
    onSuccess: (next, action) => {
      queryClient.setQueryData(webhookKey(definitionId), {
        enabled: next.enabled,
        url: next.url,
      })
      setIssued(action === 'rotate' ? (next.token ?? null) : null)
    },
    onError: (error) =>
      toast.error(t('data.triggersOutputs.couldChangeWebhook'), {
        description:
          error instanceof Error
            ? error.message
            : t('data.triggersOutputs.serverRefused'),
      }),
  })

  const enabled = state.data?.enabled ?? false

  return (
    <div className="rounded border border-line">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="text-body text-fg">
            {t('data.triggersOutputs.instrumentAnotherSystemStart')}
          </div>
        </div>
        {state.isLoading ? (
          <LoadingBlock label={t('common.states.loading')} />
        ) : (
          <Status tone={enabled ? 'ok' : 'none'}>
            {enabled
              ? t('data.triggersOutputs.on')
              : t('data.triggersOutputs.off')}
          </Status>
        )}
        {enabled ? (
          <Button
            disabled={change.isPending}
            onClick={() => change.mutate('disable')}
          >
            {t('data.triggersOutputs.turnOff')}
          </Button>
        ) : (
          <Button
            disabled={change.isPending || state.isError}
            onClick={() => change.mutate('rotate')}
          >
            {t('data.triggersOutputs.turnOn')}
          </Button>
        )}
      </div>
      {state.isError ? (
        <div className="border-t border-line px-3 py-2.5">
          <Notice tone="warn">
            {state.error instanceof Error
              ? state.error.message
              : t('data.triggersOutputs.webhookCouldRead')}
          </Notice>
        </div>
      ) : null}
      {enabled && state.data ? (
        <WebhookCredentials
          url={state.data.url}
          issued={issued}
          pending={change.isPending}
          onRotate={() => change.mutate('rotate')}
        />
      ) : null}
    </div>
  )
}

function WebhookCredentials({
  url,
  issued,
  pending,
  onRotate,
}: {
  url: string
  issued: string | null
  pending: boolean
  onRotate: () => void
}) {
  return (
    <div className="grid gap-3 border-t border-line bg-surface-sunken px-3 py-3">
      <div>
        <div className="text-caption text-fg-muted">
          {t('data.triggersOutputs.url')}
        </div>
        <div className="flex items-center gap-2">
          <Card
            render={<code />}
            padding="sm"
            className="flex-1 truncate px-2 py-1 text-caption"
          >
            {url}
          </Card>
          <Button
            icon="copy"
            onClick={() => {
              void Promise.resolve()
                .then(() => navigator.clipboard.writeText(url))
                .then(() => toast(t('data.triggersOutputs.urlCopied')))
                .catch(() =>
                  toast.error(t('data.triggersOutputs.couldCopyUrl')),
                )
            }}
          >
            {t('common.actions.copy')}
          </Button>
        </div>
      </div>
      <div>
        <div className="text-caption text-fg-muted">
          {t('data.triggersOutputs.signingToken')}
        </div>
        <div className="flex items-center gap-2">
          <Card
            render={<code />}
            padding="sm"
            className="flex-1 truncate px-2 py-1 text-caption"
          >
            {issued ?? '••••••••••••••••••••'}
          </Card>
          <Button disabled={pending} onClick={onRotate}>
            {t('data.triggersOutputs.rotate')}
          </Button>
        </div>
      </div>
      <Muted>
        {issued
          ? t('data.triggersOutputs.copyTokenNowShown')
          : t('data.triggersOutputs.requestsWithoutTokenWithout')}
      </Muted>
    </div>
  )
}
