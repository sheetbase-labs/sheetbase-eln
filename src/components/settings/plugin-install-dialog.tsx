import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { Notice } from '#/components/ui/alert'
import { SectionHeading } from '#/components/ui/section-heading'
import { toast } from '#/components/ui/sonner'
import { CheckRow } from '#/components/settings/settings-page'
import { PluginRemoteKeyDialog } from '#/components/settings/plugin-remote-key-dialog'
import type { RemoteKey } from '#/components/settings/plugin-remote-key-dialog'
import type { PluginSetupTarget } from '#/components/settings/plugin-setup-dialog'
import { PluginInstallSetup } from '#/components/settings/plugin-install-setup'
import { PluginCatalogue } from '#/components/settings/plugin-catalogue'
import { t } from '#/copy'
import { extensionQueryKeys } from '#/lib/extensions/client'
import type { PluginCheckResult } from '#/lib/extensions/install.server'
import { EXTENSION_PLACES } from '#/lib/extensions/points'
import { pluginRuntimeQueryKey } from '#/lib/extensions/runtime-client'
import type { ExtensionAddDetail } from '#/lib/extensions/runner-points'
import { pluginSetupQueryKey } from '#/lib/plugin-setup'
import { pluginCatalogueQueryKey } from '#/lib/extensions/catalogue-client'
import type { CatalogueEntryView } from '#/lib/extensions/catalogue-client'
import { pluginTrustQueryKey } from '#/lib/extensions/trust-client'
import { SETUP_SECTIONS, labSetupPreviewSchema } from '#/lib/setup-file'

const formatSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`

function addDetailLabel(detail: string) {
  // SAFETY: Both installed and checked plugins get these keys from describeRunnerAdds' fixed ExtensionAddDetail vocabulary.
  const key = detail as ExtensionAddDetail

  return t(`plugins.admin.access.${key}`)
}

type InstallStep =
  | { kind: 'choose' }
  | { kind: 'reading'; file: string }
  | { kind: 'problems'; problems: string[] }
  | { kind: 'review'; source: PluginSource; plugin: PluginCheckResult }

type PluginSource =
  { kind: 'file'; file: File } | { kind: 'entry'; entry: string }

const pluginCheckSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  description: z.string(),
  author: z.string().nullable(),
  permissions: z.array(z.string()),
  adds: z.array(
    z.object({
      point: z.enum(EXTENSION_PLACES),
      items: z.array(
        z.object({
          id: z.string(),
          title: z.string(),
          detail: z.string(),
          text: z.string().optional(),
        }),
      ),
    }),
  ),
  fileCount: z.number(),
  size: z.number(),
  sha256: z.string(),
  python: z.object({
    requirements: z.array(z.string()),
    network: z.array(z.string()),
  }),
  remote: z
    .object({ url: z.string(), host: z.string(), private: z.boolean() })
    .nullable(),
  existing: z
    .object({ key: z.string(), version: z.string(), status: z.string() })
    .nullable(),
  changes: z.object({
    added: z.array(z.string()),
    removed: z.array(z.string()),
  }),
  examples: z.number(),
  hasUi: z.boolean(),
  trust: z.discriminatedUnion('state', [
    z.object({ state: z.literal('unsigned') }),
    z.object({
      state: z.literal('verified'),
      signer: z.string(),
      keyId: z.string(),
    }),
    z.object({
      state: z.literal('refused'),
      reason: z.enum(['changed', 'unknown-key', 'bad-signature', 'unreadable']),
      message: z.string(),
      keyId: z.string().nullable(),
    }),
  ]),
  setup: z
    .object({
      items: z.array(
        z.object({
          section: z.enum(SETUP_SECTIONS),
          key: z.string(),
          label: z.string(),
        }),
      ),
      preview: labSetupPreviewSchema.nullable(),
    })
    .nullable(),
}) satisfies z.ZodType<PluginCheckResult>

type PluginCheck = z.infer<typeof pluginCheckSchema>

async function sendPlugin(
  source: PluginSource,
  mode: 'check' | 'install',
): Promise<
  | {
      plugin: PluginCheckResult
      remoteSecret: string | null
      extensionId?: string
    }
  | { problems: string[] }
> {
  const acknowledge = mode === 'install' ? '&acknowledge=1' : ''

  const response =
    source.kind === 'file'
      ? await fetch(`/api/plugins/install?mode=${mode}${acknowledge}`, {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream' },
          body: await source.file.arrayBuffer(),
        })
      : await fetch(
          `/api/plugins/catalogue?entry=${encodeURIComponent(source.entry)}&mode=${mode}${acknowledge}`,
          { method: 'POST' },
        )

  if (!response.ok) {
    const body = z
      .object({
        error: z
          .object({
            message: z.string().optional(),
            problems: z.array(z.string()).optional(),
          })
          .optional(),
      })
      .safeParse(await response.json().catch(() => null))

    return {
      problems: body.success
        ? (body.data.error?.problems ?? [
            body.data.error?.message ?? t('plugins.admin.install.readFailed'),
          ])
        : [t('plugins.admin.install.readFailed')],
    }
  }

  const body = z
    .object({
      plugin: pluginCheckSchema,
      remoteSecret: z.string().nullable().optional(),
      extension: z.object({ id: z.string() }).optional(),
    })
    .safeParse(await response.json().catch(() => null))

  return body.success
    ? {
        plugin: body.data.plugin,
        remoteSecret: body.data.remoteSecret ?? null,
        extensionId: body.data.extension?.id,
      }
    : { problems: [t('plugins.admin.install.readFailed')] }
}

function InstallReview({
  plugin,
  trusted,
  onTrustedChange,
}: {
  plugin: PluginCheck
  trusted: boolean
  onTrustedChange: (trusted: boolean) => void
}) {
  return (
    <div className="flex flex-col gap-4">
      <PluginPackageSummary plugin={plugin} />
      <PluginPermissions plugin={plugin} />
      <PluginContributions adds={plugin.adds} />
      <PluginInstallSetup plugin={plugin} />
      <p className="text-caption text-fg-faint">
        {t('plugins.admin.install.files', {
          count: plugin.fileCount,
          size: formatSize(plugin.size),
        })}
      </p>
      <CheckRow
        checked={trusted}
        onCheckedChange={(next) => onTrustedChange(next === true)}
        title={t('plugins.admin.install.trust')}
      />
    </div>
  )
}

function InstallStepView({
  step,
  onChoose,
  onEntry,
}: {
  step: InstallStep
  onChoose: () => void
  onEntry: (entry: CatalogueEntryView) => void
}) {
  return (
    <>
      {step.kind === 'problems' ? (
        <Notice tone="bad" title={t('plugins.admin.install.problems')}>
          <ul className="list-disc pl-4">
            {step.problems.slice(0, 6).map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
      {step.kind === 'choose' || step.kind === 'problems' ? (
        <div className="flex flex-col items-start gap-2">
          <Button type="button" variant="secondary" onClick={() => onChoose()}>
            {t('plugins.admin.install.choose')}
          </Button>
          <p className="text-caption text-fg-muted">
            {t('plugins.admin.install.chooseHint')}
          </p>
          <SectionHeading as="h3" level="small">
            {t('plugins.admin.install.catalogueTitle')}
          </SectionHeading>
          <PluginCatalogue onChoose={onEntry} />
        </div>
      ) : null}
      {step.kind === 'reading' ? (
        <p className="text-body text-fg-muted">
          {t('plugins.admin.install.reading', { file: step.file })}
        </p>
      ) : null}
    </>
  )
}

export function PluginInstallDialog({
  open,
  onOpenChange,
  onInstalled,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onInstalled: (message: string, setup?: PluginSetupTarget) => void
}) {
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<InstallStep>({ kind: 'choose' })
  const [trusted, setTrusted] = useState(false)
  const [shownKey, setShownKey] = useState<RemoteKey | null>(null)

  function reset() {
    setStep({ kind: 'choose' })
    setTrusted(false)

    if (input.current) input.current.value = ''
  }

  async function pick(source: PluginSource, label: string) {
    setStep({ kind: 'reading', file: label })
    setTrusted(false)

    const result = await sendPlugin(source, 'check').catch(() => ({
      problems: [t('plugins.admin.install.readFailed')],
    }))

    setStep(
      'plugin' in result
        ? { kind: 'review', source, plugin: result.plugin }
        : { kind: 'problems', problems: result.problems },
    )
  }

  const pickFile = (file: File | undefined) =>
    file ? pick({ kind: 'file', file }, file.name) : undefined

  const install = useMutation({
    mutationFn: async (source: PluginSource) => {
      const result = await sendPlugin(source, 'install')

      if ('problems' in result) throw new Error(result.problems[0])

      return result
    },
    onSuccess: async ({ plugin, remoteSecret, extensionId }) => {
      reset()
      await queryClient.invalidateQueries({
        queryKey: extensionQueryKeys.extensions,
      })
      await queryClient.invalidateQueries({ queryKey: pluginRuntimeQueryKey })
      await queryClient.invalidateQueries({
        queryKey: pluginCatalogueQueryKey,
      })
      await queryClient.invalidateQueries({ queryKey: pluginTrustQueryKey })
      await queryClient.invalidateQueries({ queryKey: pluginSetupQueryKey })
      onInstalled(
        plugin.existing
          ? t('plugins.admin.install.updated', {
              name: plugin.name,
              version: plugin.version,
            })
          : t('plugins.admin.install.added', { name: plugin.name }),
        plugin.setup && extensionId
          ? {
              extensionId,
              name: plugin.name,
              version: plugin.version,
            }
          : undefined,
      )

      if (remoteSecret && plugin.remote)
        setShownKey({
          name: plugin.name,
          address: plugin.remote.url,
          secret: remoteSecret,
        })
    },
    onError: () => toast.error(t('plugins.admin.install.failed')),
  })

  const review = step.kind === 'review' ? step : null
  const plugin = review?.plugin

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) reset()
          onOpenChange(next)
        }}
      >
        <DialogContent className="w-[min(640px,calc(100vw-32px))]">
          <DialogHeader
            title={t('plugins.admin.install.title')}
            description={t('plugins.admin.install.intro')}
          />
          <DialogBody>
            <input
              ref={input}
              type="file"
              accept=".sbplugin,.zip"
              className="sr-only"
              aria-label={t('plugins.admin.install.choose')}
              onChange={(event) => void pickFile(event.target.files?.[0])}
            />
            <InstallStepView
              step={step}
              onChoose={() => input.current?.click()}
              onEntry={(entry) =>
                void pick({ kind: 'entry', entry: entry.entry }, entry.name)
              }
            />
            {plugin ? (
              <InstallReview
                plugin={plugin}
                trusted={trusted}
                onTrustedChange={setTrusted}
              />
            ) : null}
          </DialogBody>
          <DialogFooter>
            {step.kind === 'review' || step.kind === 'problems' ? (
              <Button type="button" variant="secondary" onClick={reset}>
                {t('plugins.admin.install.chooseAnother')}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              {t('plugins.admin.install.cancel')}
            </Button>
            {review ? (
              <Button
                type="button"
                disabled={!trusted || install.isPending}
                onClick={() => install.mutate(review.source)}
              >
                {install.isPending
                  ? t('plugins.admin.install.adding')
                  : plugin?.existing
                    ? t('plugins.admin.install.submitUpdate')
                    : t('plugins.admin.install.submit')}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {shownKey ? (
        <PluginRemoteKeyDialog
          remoteKey={shownKey}
          onClose={() => setShownKey(null)}
        />
      ) : null}
    </>
  )
}

function PluginContributions({ adds }: Pick<PluginCheckResult, 'adds'>) {
  return (
    <section aria-labelledby="plugin-adds">
      <SectionHeading as="h3" level="small" id="plugin-adds">
        {t('plugins.admin.install.adds')}
      </SectionHeading>
      {adds.length === 0 ? (
        <p className="text-body text-fg-muted">
          {t('plugins.admin.install.addsNothing')}
        </p>
      ) : (
        <ul className="mt-1 flex flex-col gap-1 text-body text-fg-muted">
          {adds.map((group) => (
            <li key={group.point}>
              <span className="font-medium text-fg">
                {t(`plugins.admin.points.${group.point}`)}
              </span>
              <ul className="list-disc pl-5">
                {group.items.map((item) => (
                  <li key={item.id}>
                    {item.title}
                    <span className="text-fg-faint">
                      {' '}
                      · {addDetailLabel(item.detail)}
                    </span>
                    {item.text ? (
                      <blockquote className="mt-1 whitespace-pre-wrap border-l-2 border-border pl-3 text-label text-fg-muted">
                        {item.text}
                      </blockquote>
                    ) : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function PluginPackageSummary({ plugin }: { plugin: PluginCheckResult }) {
  return (
    <>
      <div>
        <div className="text-heading font-medium text-fg">
          {plugin.name}{' '}
          <span className="text-body font-normal text-fg-muted">
            {plugin.version}
            {plugin.author
              ? ` · ${t('plugins.admin.by', { author: plugin.author })}`
              : ''}
          </span>
        </div>
        <p className="mt-1 text-body text-fg-muted">{plugin.description}</p>
      </div>
      {plugin.trust.state === 'verified' ? (
        <Notice
          tone="info"
          title={t('plugins.admin.install.signedTitle', {
            signer: plugin.trust.signer,
          })}
        >
          <p>
            {t('plugins.admin.install.signedBody', {
              signer: plugin.trust.signer,
              keyId: plugin.trust.keyId,
            })}
          </p>
        </Notice>
      ) : (
        <Notice tone="info" title={t('plugins.admin.install.unsignedTitle')}>
          <p>{t('plugins.admin.install.unsignedBody')}</p>
        </Notice>
      )}
      {plugin.existing ? (
        <Notice
          tone="info"
          title={t('plugins.admin.install.newVersion', {
            version: plugin.existing.version,
          })}
        >
          <p>{t('plugins.admin.install.newVersionBody')}</p>
          {plugin.changes.added.length > 0 ? (
            <p>
              {t('plugins.admin.install.changesAdded', {
                items: plugin.changes.added
                  .map((item) => item.split(':')[1])
                  .join(', '),
              })}
            </p>
          ) : null}
          {plugin.changes.removed.length > 0 ? (
            <p>
              {t('plugins.admin.install.changesRemoved', {
                items: plugin.changes.removed
                  .map((item) => item.split(':')[1])
                  .join(', '),
              })}
            </p>
          ) : null}
        </Notice>
      ) : null}
    </>
  )
}

function PluginPermissions({ plugin }: { plugin: PluginCheckResult }) {
  return (
    <section aria-labelledby="plugin-asks">
      <SectionHeading as="h3" level="small" id="plugin-asks">
        {t('plugins.admin.install.asks')}
      </SectionHeading>
      <ul className="mt-1 list-disc pl-5 text-body text-fg-muted">
        <li>
          {plugin.remote
            ? t('plugins.admin.install.asksCodeRemote')
            : t('plugins.admin.install.asksCode')}
        </li>
        {plugin.hasUi ? <li>{t('plugins.admin.install.asksUi')}</li> : null}
        {plugin.remote ? (
          <li>
            {t('plugins.admin.install.asksRemote', {
              address: plugin.remote.url,
            })}{' '}
            {plugin.remote.private
              ? t('plugins.admin.install.asksRemotePrivate')
              : ''}{' '}
            {plugin.existing ? t('plugins.admin.install.asksRemoteMoved') : ''}
          </li>
        ) : (
          <>
            <li>
              {plugin.python.requirements.length > 0
                ? t('plugins.admin.install.asksPackages', {
                    packages: plugin.python.requirements.join(', '),
                  })
                : t('plugins.admin.install.asksNoPackages')}
            </li>
            <li>
              {plugin.python.network.length > 0
                ? t('plugins.admin.install.asksNetwork', {
                    hosts: plugin.python.network.join(', '),
                  })
                : t('plugins.admin.install.asksNoNetwork')}
            </li>
          </>
        )}
        <li>
          {plugin.permissions.length > 0 &&
          !(
            plugin.permissions.length === 1 &&
            plugin.permissions[0] === 'projects:read'
          )
            ? t('plugins.admin.install.asksScopes', {
                scopes: plugin.permissions.join(', '),
              })
            : t('plugins.admin.install.asksNothing')}
        </li>
      </ul>
    </section>
  )
}
