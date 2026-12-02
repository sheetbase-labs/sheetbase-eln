import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Field, Input } from '#/components/ui/input'
import { Muted, Section } from '#/components/ui/layout'
import { toast } from '#/components/ui/sonner'
import { CheckRow } from '#/components/settings/settings-page'
import {
  removeBackupTargetFn,
  saveBackupTargetFn,
  testBackupTargetFn,
} from '#/lib/workspace-backups'
import type { BackupsOverview } from '#/lib/workspace-backups'
import { formatDate } from '#/lib/format-date'
import { t } from '#/copy'

/**
 * Settings → Backups → Off-site copy: where the backups are sent, set here
 * and not in the server's environment. The secret key goes in once, is stored
 * sealed and is never shown again. Saving tests the bucket straight away by
 * writing, reading back and deleting a small file.
 */
export function BackupTargetForm({
  workspaceId,
  canManage,
  overview,
  onChanged,
}: {
  workspaceId: string
  canManage: boolean
  overview: BackupsOverview
  onChanged: () => void
}) {
  const saved = overview.target
  const [form, setForm] = useState<TargetFields>(() => initialFields(saved))
  const [secret, setSecret] = useState('')
  const [error, setError] = useState<string | null>(null)

  const set = (patch: Partial<TargetFields>) =>
    setForm((current) => ({ ...current, ...patch }))

  const save = useMutation({
    mutationFn: () =>
      saveBackupTargetFn({
        data: {
          workspaceId,
          bucket: form.bucket,
          endpoint: form.endpoint || null,
          region: form.region,
          accessKeyId: form.accessKeyId,
          secretAccessKey: secret || null,
          prefix: form.prefix,
          pathStyle: form.pathStyle,
        },
      }),
    onSuccess: (result) => {
      setSecret('')
      setError(saveFailure(result))
      onChanged()
    },
    onError: () => toast.error(t('settings.backups.offsiteSaveFailedToast')),
  })

  const retest = useMutation({
    mutationFn: () => testBackupTargetFn({ data: { workspaceId } }),
    onSuccess: (result) => {
      setError(result.ok ? null : result.error)
      onChanged()
    },
  })

  const remove = useMutation({
    mutationFn: () => removeBackupTargetFn({ data: { workspaceId } }),
    onSuccess: () => {
      toast.success(t('settings.backups.offsiteRemovedToast'))
      setForm(initialFields(null))
      setSecret('')
      setError(null)
      onChanged()
    },
  })

  const ready =
    form.bucket.trim() !== '' &&
    form.accessKeyId.trim() !== '' &&
    (Boolean(saved) || secret.length > 0)

  return (
    <Section title={t('settings.backups.offsiteTitle')}>
      {/* react-doctor-disable-next-line react-doctor/no-prevent-default -- The form saves through a mutation and has no action to post to; Enter submits it in place. */}
      <form
        className="flex max-w-xl flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault()

          if (ready && canManage) save.mutate()
        }}
      >
        <Muted>{t('settings.backups.offsiteIntro')}</Muted>
        {overview.hostBucket && !saved ? (
          <Notice tone="info">{t('settings.backups.offsiteHost')}</Notice>
        ) : null}
        <TargetGrid
          form={form}
          secret={secret}
          kept={Boolean(saved)}
          disabled={!canManage}
          onChange={set}
          onSecret={setSecret}
        />
        <CheckRow
          title={t('settings.backups.offsitePathStyle')}
          body={t('settings.backups.offsitePathStyleBody')}
          checked={form.pathStyle}
          onCheckedChange={(pathStyle) => set({ pathStyle })}
          disabled={!canManage}
        />
        <TargetStatus
          saved={saved}
          lastError={error ?? saved?.lastTestError ?? null}
        />
        {canManage ? (
          <TargetActions
            saved={Boolean(saved)}
            ready={ready}
            saving={save.isPending}
            testing={retest.isPending}
            removing={remove.isPending}
            onTest={() => retest.mutate()}
            onRemove={() => remove.mutate()}
          />
        ) : (
          <Muted>{t('settings.backups.offsiteViewOnly')}</Muted>
        )}
      </form>
    </Section>
  )
}

interface TargetFields {
  bucket: string
  endpoint: string
  region: string
  accessKeyId: string
  prefix: string
  pathStyle: boolean
}

function initialFields(saved: BackupsOverview['target']): TargetFields {
  return {
    bucket: saved?.bucket ?? '',
    endpoint: saved?.endpoint ?? '',
    region: saved?.region ?? 'us-east-1',
    accessKeyId: saved?.accessKeyId ?? '',
    prefix: saved?.prefix ?? '',
    pathStyle: saved?.pathStyle ?? true,
  }
}

/** Toasts the outcome of a save and returns the reason to keep showing, if any. */
function saveFailure(
  result: Awaited<ReturnType<typeof saveBackupTargetFn>>,
): string | null {
  if (!result.ok) {
    toast.error(t('settings.backups.offsiteSaveFailedToast'), {
      description: result.error,
    })

    return result.error
  }

  if (result.test.ok) {
    toast.success(t('settings.backups.offsiteSavedToast'))

    return null
  }

  toast.error(t('settings.backups.offsiteTestFailedToast'), {
    description: result.test.error,
  })

  return result.test.error
}

function TargetGrid({
  form,
  secret,
  kept,
  disabled,
  onChange,
  onSecret,
}: {
  form: TargetFields
  secret: string
  kept: boolean
  disabled: boolean
  onChange: (patch: Partial<TargetFields>) => void
  onSecret: (value: string) => void
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label={t('settings.backups.offsiteBucket')}>
        <Input
          value={form.bucket}
          disabled={disabled}
          autoComplete="off"
          onChange={(e) => onChange({ bucket: e.target.value })}
        />
      </Field>
      <Field
        label={t('settings.backups.offsiteEndpoint')}
        hint={t('settings.backups.offsiteEndpointHint')}
      >
        <Input
          value={form.endpoint}
          disabled={disabled}
          inputMode="url"
          autoComplete="off"
          onChange={(e) => onChange({ endpoint: e.target.value })}
        />
      </Field>
      <Field label={t('settings.backups.offsiteAccessKey')}>
        <Input
          value={form.accessKeyId}
          disabled={disabled}
          autoComplete="off"
          onChange={(e) => onChange({ accessKeyId: e.target.value })}
        />
      </Field>
      <Field
        label={t('settings.backups.offsiteSecret')}
        hint={
          kept
            ? t('settings.backups.offsiteSecretKept')
            : t('settings.backups.offsiteSecretHint')
        }
      >
        <Input
          type="password"
          value={secret}
          disabled={disabled}
          autoComplete="new-password"
          onChange={(e) => onSecret(e.target.value)}
        />
      </Field>
      <Field label={t('settings.backups.offsiteRegion')}>
        <Input
          value={form.region}
          disabled={disabled}
          autoComplete="off"
          onChange={(e) => onChange({ region: e.target.value })}
        />
      </Field>
      <Field
        label={t('settings.backups.offsitePrefix')}
        hint={t('settings.backups.offsitePrefixHint')}
      >
        <Input
          value={form.prefix}
          disabled={disabled}
          autoComplete="off"
          onChange={(e) => onChange({ prefix: e.target.value })}
        />
      </Field>
    </div>
  )
}

function TargetStatus({
  saved,
  lastError,
}: {
  saved: BackupsOverview['target']
  lastError: string | null
}) {
  if (!saved) return null

  if (lastError) {
    return (
      <Notice tone="warn">
        {t('settings.backups.offsiteTestFailed', { reason: lastError })}
      </Notice>
    )
  }

  return (
    <Muted>
      {saved.lastTestedAt
        ? t('settings.backups.offsiteTestOk', {
            when: formatDate(saved.lastTestedAt, { time: true }),
          })
        : t('settings.backups.offsiteNeverTested')}
    </Muted>
  )
}

function TargetActions({
  saved,
  ready,
  saving,
  testing,
  removing,
  onTest,
  onRemove,
}: {
  saved: boolean
  ready: boolean
  saving: boolean
  testing: boolean
  removing: boolean
  onTest: () => void
  onRemove: () => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" variant="primary" disabled={!ready || saving}>
        {saving
          ? t('settings.backups.offsiteSaving')
          : t('settings.backups.offsiteSave')}
      </Button>
      {saved ? (
        <>
          <Button type="button" disabled={testing} onClick={onTest}>
            {t('settings.backups.offsiteTest')}
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={removing}
            onClick={onRemove}
          >
            {t('settings.backups.offsiteRemove')}
          </Button>
        </>
      ) : null}
    </div>
  )
}
