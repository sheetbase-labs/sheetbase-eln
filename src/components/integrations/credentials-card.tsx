import { useState } from 'react'
import { formatDate } from '#/lib/format-date'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { Button } from '#/components/ui/button'
import { Field, Input } from '#/components/ui/input'
import { Notice } from '#/components/ui/alert'
import { Section } from '#/components/ui/layout'
import { Icon } from '#/components/icons'
import {
  deleteConnectorSecretFn,
  listConnectorSecretNamesFn,
  setConnectorSecretFn,
} from '#/lib/connector-secret-admin'
import type { ConnectorSecretEntry } from '#/lib/connector-secret-admin'
import { withStoredName } from '#/lib/connector-secret-names'
import { t } from '#/copy'

/** What the card calls on the server, so a test can stand in for it. */
export interface ConnectorSecretApi {
  list: (input: {
    data: { workspaceId: string; connectorId: string }
  }) => Promise<ConnectorSecretEntry[]>
  set: (input: {
    data: {
      workspaceId: string
      connectorId: string
      secretName: string
      value: string
    }
  }) => Promise<{ secretName: string; rotated: boolean }>
  remove: (input: {
    data: { workspaceId: string; connectorId: string; secretName: string }
  }) => Promise<{ deleted: boolean }>
}

const SECRET_API: ConnectorSecretApi = {
  list: listConnectorSecretNamesFn,
  set: setConnectorSecretFn,
  remove: deleteConnectorSecretFn,
}

export function ConnectorCredentialsCard({
  workspaceId,
  connectorId,
  requiredSecrets,
  canManage,
  api = SECRET_API,
}: {
  workspaceId: string
  connectorId: string

  requiredSecrets: readonly string[]
  canManage: boolean
  api?: ConnectorSecretApi
}) {
  const queryClient = useQueryClient()
  const [secretName, setSecretName] = useState('')
  const [value, setValue] = useState('')
  const [error, setError] = useState<string | null>(null)

  const secretsQuery = useQuery({
    queryKey: ['connectors', connectorId, 'secret-names'],
    queryFn: () => api.list({ data: { workspaceId, connectorId } }),
  })

  const setMutation = useMutation({
    mutationFn: (input: { secretName: string; value: string }) =>
      api.set({ data: { workspaceId, connectorId, ...input } }),
    onSuccess: (stored) => {
      setError(null)
      setValue('')
      queryClient.setQueryData<ConnectorSecretEntry[]>(
        ['connectors', connectorId, 'secret-names'],
        (current) => withStoredName(current, stored.secretName),
      )
      void queryClient.invalidateQueries({
        queryKey: ['connectors', connectorId, 'secret-names'],
      })
    },
    onError: (cause) =>
      setError(cause instanceof Error ? cause.message : String(cause)),
  })

  const deleteMutation = useMutation({
    mutationFn: (name: string) =>
      api.remove({
        data: { workspaceId, connectorId, secretName: name },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ['connectors', connectorId, 'secret-names'],
      })
    },
  })

  const stored = new Set(
    (secretsQuery.data ?? []).map((entry) => entry.secretName),
  )

  const missing = requiredSecrets.filter((name) => !stored.has(name))

  if (!canManage) {
    return null
  }

  return (
    <Section title={t('settings.integrations.credentialsCard.credentials')}>
      <p className="m-0 text-body text-fg-muted">
        {t('settings.integrations.credentialsCard.sealedServerSide')}
        {missing.length > 0 ? (
          <span className="ml-1 text-danger-text">
            {t('settings.integrations.credentialsCard.missingRequired', {
              missing: missing.join(', '),
            })}
          </span>
        ) : null}
      </p>

      <div className="flex flex-col divide-y divide-border rounded-lg border border-border">
        {(secretsQuery.data ?? []).map((entry) => (
          <div
            key={entry.secretName}
            className="flex items-center justify-between gap-2 px-3 py-2"
          >
            <span className="flex items-center gap-2 mono text-label">
              <Icon name="key" size={14} />
              {entry.secretName}
              <span className="text-fg-muted">
                updated {formatDate(entry.updatedAt, { time: true })}
              </span>
            </span>
            <Button
              size="sm"
              variant="quiet"
              aria-label={t(
                'settings.integrations.credentialsCard.deleteAria',
                { secretName: entry.secretName },
              )}
              disabled={deleteMutation.isPending}
              onClick={() => deleteMutation.mutate(entry.secretName)}
            >
              <Icon name="x" size={14} />
            </Button>
          </div>
        ))}
        {(secretsQuery.data ?? []).length === 0 && !secretsQuery.isError && (
          <p className="m-0 px-3 py-2 text-label text-fg-muted">
            {t('settings.integrations.credentialsCard.credentialsStoredYet')}
          </p>
        )}
      </div>

      <div className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
        <Field label={t('settings.integrations.credentialsCard.secretName')}>
          <Input
            value={secretName}
            onChange={(event) => setSecretName(event.target.value)}
            placeholder="access_key_id"
          />
        </Field>
        <Field label={t('settings.integrations.credentialsCard.value')}>
          <Input
            type="password"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="••••••••"
          />
        </Field>
        <Button
          disabled={
            !secretName.trim() || !value.trim() || setMutation.isPending
          }
          onClick={() => setMutation.mutate({ secretName, value })}
        >
          {stored.has(secretName)
            ? t('settings.integrations.credentialsCard.rotateAction')
            : t('settings.integrations.credentialsCard.setAction')}
        </Button>
      </div>
      {secretsQuery.isError && (
        <Notice
          tone="bad"
          action={
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void secretsQuery.refetch()}
            >
              {t('settings.integrations.credentialsCard.tryAgain')}
            </Button>
          }
        >
          {t('settings.integrations.credentialsCard.listFailed')}
        </Notice>
      )}
      {error && <Notice tone="bad">{error}</Notice>}
    </Section>
  )
}
