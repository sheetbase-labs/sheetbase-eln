import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Checkbox } from '#/components/ui/checkbox'
import { Field, Input } from '#/components/ui/input'
import { Secret } from '#/components/ui/secret'
import { Status } from '#/components/ui/status'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import {
  pluginRuntimeQueryKey,
  reinstallPluginPackages,
  rotateRemoteSecret,
  setPluginLimits,
  setRemotePrivate,
} from '#/lib/extensions/runtime-client'
import {
  DEFAULT_PLUGIN_LIMITS,
  PLUGIN_LIMIT_KEYS,
} from '#/lib/extensions/runtime-config'
import type {
  PluginLimitOverrides,
  PluginLimits,
  PluginRuntimeInfo,
} from '#/lib/extensions/runtime-config'

import { environmentTone } from './plugin-status'
import { SectionHeading } from '#/components/ui/section-heading'
import { Card } from '#/components/ui/card'

export { environmentTone } from './plugin-status'

const formSchema = z.record(z.enum(PLUGIN_LIMIT_KEYS), z.string())

type Form = z.infer<typeof formSchema>

const formFrom = (overrides: PluginLimitOverrides): Form =>
  formSchema.parse(
    Object.fromEntries(
      PLUGIN_LIMIT_KEYS.map((key) => {
        const value = overrides[key]

        return [key, value == null ? '' : String(value)]
      }),
    ),
  )

const shown = (key: keyof PluginLimits) => {
  const value = DEFAULT_PLUGIN_LIMITS[key]

  return value === null ? t('plugins.admin.runtime.noLimit') : String(value)
}

function parseForm(form: Form) {
  const overrides: PluginLimitOverrides = {}
  const invalid: Partial<Record<keyof PluginLimits, string>> = {}

  for (const key of PLUGIN_LIMIT_KEYS) {
    const text = form[key].trim()

    if (text === '') continue
    const value = Number(text)
    const whole = key !== 'cpus'

    if (
      !Number.isFinite(value) ||
      value <= 0 ||
      (whole && !Number.isInteger(value))
    ) {
      invalid[key] = whole
        ? t('plugins.admin.runtime.invalid')
        : t('plugins.admin.runtime.invalidDecimal')
      continue
    }

    if (value === DEFAULT_PLUGIN_LIMITS[key]) continue
    overrides[key] = value
  }

  return { overrides, invalid }
}

export function PluginRuntimeDialog({
  name,
  info,
  loading,
  onClose,
}: {
  name: string
  info: PluginRuntimeInfo | undefined
  loading: boolean
  onClose: () => void
}) {
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogContent className="w-[min(720px,calc(100vw-32px))]">
        <DialogHeader
          title={
            info?.remote
              ? t('plugins.admin.runtime.remoteTitle', { name })
              : t('plugins.admin.runtime.title', { name })
          }
          description={
            info?.remote
              ? t('plugins.admin.runtime.remoteIntro')
              : t('plugins.admin.runtime.intro')
          }
        />
        {info ? (
          <RuntimeForm
            key={info.extensionId}
            name={name}
            info={info}
            onClose={onClose}
          />
        ) : (
          <DialogBody>
            {loading ? null : (
              <Notice tone="bad">{t('plugins.admin.runtime.loadError')}</Notice>
            )}
          </DialogBody>
        )}
      </DialogContent>
    </Dialog>
  )
}

function RuntimeForm({
  name,
  info,
  onClose,
}: {
  name: string
  info: PluginRuntimeInfo
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState<Form>(() => formFrom(info.overrides))
  const parsed = useMemo(() => parseForm(form), [form])
  const invalid = Object.keys(parsed.invalid).length > 0

  const save = useMutation({
    mutationFn: (overrides: PluginLimitOverrides) =>
      setPluginLimits(info.extensionId, overrides),
    onSuccess: () => {
      toast(t('plugins.admin.runtime.saved', { name }))
      void queryClient.invalidateQueries({ queryKey: pluginRuntimeQueryKey })
      onClose()
    },
    onError: () => toast.error(t('plugins.admin.couldNotChange')),
  })

  return (
    <>
      <DialogBody>
        {info.remote ? (
          <RemoteSection name={name} info={info} remote={info.remote} />
        ) : (
          <SandboxSections name={name} info={info} />
        )}

        <section
          aria-labelledby="runtime-limits"
          className="flex flex-col gap-2"
        >
          <SectionHeading
            as="h3"
            level="small"
            id="runtime-limits"
            description={t('plugins.admin.runtime.limitsHint')}
          >
            {t('plugins.admin.runtime.limits')}
          </SectionHeading>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {PLUGIN_LIMIT_KEYS.map((key) => {
              const copy = {
                label: t(`plugins.admin.runtime.fields.${key}.label`),
                unit: t(`plugins.admin.runtime.fields.${key}.unit`),
                hint: t(`plugins.admin.runtime.fields.${key}.hint`),
              }

              return (
                <Field
                  key={key}
                  label={`${copy.label} (${copy.unit})`}
                  hint={`${copy.hint} ${t('plugins.admin.runtime.defaultIs', { value: shown(key) })}`}
                  error={parsed.invalid[key]}
                >
                  <Input
                    inputMode="decimal"
                    value={form[key]}
                    placeholder={shown(key)}
                    aria-invalid={parsed.invalid[key] ? true : undefined}
                    onChange={(event) =>
                      setForm((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))
                    }
                  />
                </Field>
              )
            })}
          </div>
        </section>
      </DialogBody>
      <DialogFooter>
        <Button
          type="button"
          variant="secondary"
          disabled={save.isPending}
          onClick={() => setForm(formFrom({}))}
        >
          {t('plugins.admin.runtime.useDefaults')}
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={save.isPending}
          onClick={onClose}
        >
          {t('plugins.admin.runtime.close')}
        </Button>
        <Button
          type="button"
          disabled={invalid || save.isPending}
          onClick={() => save.mutate(parsed.overrides)}
        >
          {save.isPending
            ? t('plugins.admin.runtime.saving')
            : t('plugins.admin.runtime.save')}
        </Button>
      </DialogFooter>
    </>
  )
}

function SandboxSections({
  name,
  info,
}: {
  name: string
  info: PluginRuntimeInfo
}) {
  const queryClient = useQueryClient()

  const reinstall = useMutation({
    mutationFn: () => reinstallPluginPackages(info.extensionId),
    onSuccess: () => {
      toast(t('plugins.admin.runtime.reinstalled', { name }))
      void queryClient.invalidateQueries({ queryKey: pluginRuntimeQueryKey })
    },
    onError: () => toast.error(t('plugins.admin.couldNotChange')),
  })

  const { environment } = info

  const packageVersion = (requirement: string) => {
    if (!environment.packages) return null
    const base = /^[A-Za-z0-9._-]+/.exec(requirement)?.[0]

    if (!base) return null
    const key = base.toLowerCase().replace(/[-_.]+/g, '-')

    return environment.packages[key] ?? null
  }

  return (
    <>
      <section
        aria-labelledby="runtime-packages"
        className="flex flex-col gap-2"
      >
        <SectionHeading
          as="h3"
          level="small"
          id="runtime-packages"
          action={
            info.requirements.length > 0 ? (
              <Status tone={environmentTone[environment.state]}>
                {t(`plugins.admin.runtime.state.${environment.state}`)}
              </Status>
            ) : null
          }
        >
          {t('plugins.admin.runtime.packages')}
        </SectionHeading>
        {info.requirements.length === 0 ? (
          <p className="text-body text-fg-muted">
            {t('plugins.admin.runtime.packagesNone')}
          </p>
        ) : (
          <>
            <ul className="flex flex-col gap-0.5 text-body text-fg">
              {info.requirements.map((requirement) => {
                const version = packageVersion(requirement)

                return (
                  <li key={requirement} className="flex flex-wrap gap-x-2">
                    <span className="font-mono text-label">{requirement}</span>
                    {version ? (
                      <span className="text-caption text-fg-muted">
                        {t('plugins.admin.runtime.installedAs', { version })}
                      </span>
                    ) : null}
                  </li>
                )
              })}
            </ul>
            {environment.state === 'failed' && environment.error ? (
              <Notice tone="bad">
                <pre className="whitespace-pre-wrap font-mono text-label">
                  {environment.error}
                </pre>
              </Notice>
            ) : (
              <p className="text-caption text-fg-muted">
                {t('plugins.admin.runtime.packagesHint')}
              </p>
            )}
            {environment.state === 'failed' ||
            environment.state === 'unavailable' ? (
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={reinstall.isPending}
                  onClick={() => reinstall.mutate()}
                >
                  {reinstall.isPending
                    ? t('plugins.admin.runtime.reinstalling')
                    : t('plugins.admin.runtime.reinstall')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <section
        aria-labelledby="runtime-network"
        className="flex flex-col gap-2"
      >
        <SectionHeading as="h3" level="small" id="runtime-network">
          {t('plugins.admin.runtime.network')}
        </SectionHeading>
        {info.network.length === 0 ? (
          <p className="text-body text-fg-muted">
            {t('plugins.admin.runtime.networkNone')}
          </p>
        ) : (
          <>
            <ul className="flex flex-wrap gap-1.5">
              {info.network.map((host) => (
                <Card
                  key={host}
                  render={<li />}
                  padding="none"
                  className="rounded-md border-border-subtle bg-surface-sunken px-1.5 py-0.5 font-mono text-label text-fg"
                >
                  {host}
                </Card>
              ))}
            </ul>
            <p className="text-caption text-fg-muted">
              {t('plugins.admin.runtime.networkHint')}
            </p>
          </>
        )}
      </section>
    </>
  )
}

function RemoteSection({
  name,
  info,
  remote,
}: {
  name: string
  info: PluginRuntimeInfo
  remote: { url: string; allowPrivate: boolean }
}) {
  const queryClient = useQueryClient()
  const [fresh, setFresh] = useState<string | null>(null)

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: pluginRuntimeQueryKey })

  const allow = useMutation({
    mutationFn: (next: boolean) => setRemotePrivate(info.extensionId, next),
    onSuccess: (updated) => {
      toast(
        updated.remote?.allowPrivate
          ? t('plugins.admin.runtime.privateOn', { name })
          : t('plugins.admin.runtime.privateOff', { name }),
      )
      void refresh()
    },
    onError: () => toast.error(t('plugins.admin.couldNotChange')),
  })

  const rotate = useMutation({
    mutationFn: () => rotateRemoteSecret(info.extensionId),
    onSuccess: ({ secret }) => {
      setFresh(secret)
      toast(t('plugins.admin.runtime.newKeyShown', { name }))
      void refresh()
    },
    onError: () => toast.error(t('plugins.admin.runtime.newKeyFailed')),
  })

  return (
    <>
      <section
        aria-labelledby="runtime-address"
        className="flex flex-col gap-2"
      >
        <h3 id="runtime-address" className="text-body font-medium text-fg">
          {t('plugins.admin.runtime.address')}
        </h3>
        <p className="break-all font-mono text-label text-fg">{remote.url}</p>
        <p className="text-caption text-fg-muted">
          {t('plugins.admin.runtime.addressHint')}
        </p>
        <label className="flex items-start gap-2 text-body text-fg">
          <Checkbox
            checked={remote.allowPrivate}
            disabled={allow.isPending}
            onCheckedChange={(next) => allow.mutate(next === true)}
          />
          <span className="flex flex-col">
            <span>{t('plugins.admin.runtime.privateLabel')}</span>
            <span className="text-caption text-fg-muted">
              {t('plugins.admin.runtime.privateHint')}
            </span>
          </span>
        </label>
      </section>

      <section aria-labelledby="runtime-key" className="flex flex-col gap-2">
        <h3 id="runtime-key" className="text-body font-medium text-fg">
          {t('plugins.admin.runtime.signingKey')}
        </h3>
        <p className="text-caption text-fg-muted">
          {t('plugins.admin.runtime.signingKeyHint')}
        </p>
        {fresh ? <Secret value={fresh} /> : null}
        <div>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={rotate.isPending}
            onClick={() => rotate.mutate()}
          >
            {t('plugins.admin.runtime.newKey')}
          </Button>
        </div>
      </section>
    </>
  )
}
