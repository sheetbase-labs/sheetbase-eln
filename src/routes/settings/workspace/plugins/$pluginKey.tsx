import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { z } from 'zod'

import { PluginMark } from '#/components/settings/plugin-mark'
import { PluginAdds } from '#/components/settings/plugin-adds'
import { PluginConnectionsDialog } from '#/components/settings/plugin-connections-dialog'
import { PluginRunList } from '#/components/settings/plugin-run-list'
import { PluginRemoveDialog } from '#/components/settings/plugin-remove-dialog'
import { PluginRuntimeDialog } from '#/components/settings/plugin-runtime-dialog'
import { PluginSetupDialog } from '#/components/settings/plugin-setup-dialog'
import { pluginProblem, pluginTrust } from '#/components/settings/plugin-status'
import type { PluginProblem } from '#/components/settings/plugin-status'
import { SettingsBody } from '#/components/settings/settings-page'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { EmptyState } from '#/components/ui/empty-state'
import { IconButton } from '#/components/ui/icon-button'
import { PageHeader } from '#/components/ui/layout'
import { Skeleton } from '#/components/ui/skeleton'
import { Status } from '#/components/ui/status'
import { Switch } from '#/components/ui/switch'
import { Tabs } from '#/components/ui/tabs'
import { t } from '#/copy'
import { createDataClient } from '#/lib/data-client'
import type { ExtensionWire } from '#/lib/extensions/client'
import {
  listPluginRunLogs,
  pluginRunLogsQueryKey,
} from '#/lib/extensions/run-logs-client'
import type { InstalledTrustView } from '#/lib/extensions/trust-client'
import { usePluginAdmin } from '#/lib/extensions/use-plugin-admin'

const fixSchema = z.enum(['packages', 'connections', 'setup'])

export const Route = createFileRoute('/settings/workspace/plugins/$pluginKey')({
  validateSearch: z.object({
    fix: fixSchema.optional().catch(undefined),
    tab: z.enum(['adds', 'activity']).optional().catch(undefined),
  }),
  component: PluginPage,
})

const client = createDataClient()

type Dialog = z.infer<typeof fixSchema> | 'remove' | null

const TRAIL = [
  {
    label: t('plugins.admin.title'),
    link: { to: '/settings/workspace/plugins' },
  },
] as const

function PluginPage() {
  const { context } = Route.useRouteContext()
  const { pluginKey } = Route.useParams()
  const search = Route.useSearch()
  const navigate = useNavigate({ from: Route.fullPath })
  const workspaceId = context.workspace?.id ?? ''

  const canManage =
    context.workspace?.role === 'owner' || context.workspace?.role === 'admin'

  const admin = usePluginAdmin(workspaceId, canManage)
  const install = admin.installs.data?.find((row) => row.key === pluginKey)
  const [dialog, setDialog] = useState<Dialog>(search.fix ?? null)

  const closeDialog = () => {
    setDialog(null)

    if (search.fix)
      void navigate({ search: (prev) => ({ ...prev, fix: undefined }) })
  }

  if (!canManage || admin.installs.isLoading || !install) {
    return (
      <PluginPageFallback
        canManage={canManage}
        loading={admin.installs.isLoading}
      />
    )
  }

  const problem = pluginProblem({
    install,
    runtime: admin.runtimeOf(install),
    connections: admin.connectionsOf(install),
    setup: admin.setupOf(install),
  })

  const tab = search.tab ?? 'adds'
  const runtime = admin.runtimeOf(install)
  const setup = admin.setupOf(install)
  const connections = admin.connectionsOf(install)

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader
        trail={TRAIL}
        title={
          <span className="flex min-w-0 items-center gap-3">
            <PluginMark icon={install.manifest.icon} size="lg" />
            <span className="truncate">{install.name}</span>
          </span>
        }
        paneTitle={install.name}
        meta={
          <PluginMeta
            install={install}
            remote={runtime?.remote?.url}
            trust={admin.trustOf(install)}
          />
        }
        actionsInline
        actions={
          <>
            <Switch
              aria-label={t('plugins.admin.switchLabel', {
                name: install.name,
              })}
              checked={install.status === 'enabled'}
              onCheckedChange={(on) => admin.toggle.run({ install, on })}
            />
            <PluginMenu
              name={install.name}
              remote={Boolean(runtime?.remote)}
              hasSetup={Boolean(setup)}
              hasConnections={connections.length > 0}
              onOpen={setDialog}
            />
          </>
        }
        tabs={
          <Tabs
            mode="state"
            label={install.name}
            value={tab}
            onValueChange={(next) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  tab: next === 'activity' ? 'activity' : undefined,
                }),
              })
            }
            items={[
              { key: 'adds', label: t('plugins.admin.page.adds') },
              { key: 'activity', label: t('plugins.admin.page.activity') },
            ]}
          />
        }
      />
      <SettingsBody>
        <PluginState install={install} problem={problem} onFix={setDialog} />
        {install.manifest.description ? (
          <p className="max-w-prose text-body text-fg-muted">
            {install.manifest.description}
          </p>
        ) : null}
        {tab === 'activity' ? (
          <PluginActivity extensionId={install.id} />
        ) : (
          <PluginAdds manifest={install.manifest} />
        )}
      </SettingsBody>

      {dialog === 'packages' ? (
        <PluginRuntimeDialog
          name={install.name}
          info={runtime}
          loading={admin.runtimeLoading}
          onClose={closeDialog}
        />
      ) : null}
      {dialog === 'connections' ? (
        <PluginConnectionsDialog
          name={install.name}
          connections={connections}
          onClose={closeDialog}
        />
      ) : null}
      <PluginSetupDialog
        target={dialog === 'setup' && setup ? setup : null}
        onClose={closeDialog}
      />
      <PluginRemoveDialog
        removing={dialog === 'remove' ? install : null}
        hasSetup={Boolean(setup)}
        pending={admin.remove.isPending}
        onClose={closeDialog}
        onConfirm={(target) =>
          admin.remove.mutate(target, {
            onSuccess: () =>
              void navigate({ to: '/settings/workspace/plugins', search: {} }),
          })
        }
      />
    </div>
  )
}

function PluginPageFallback({
  canManage,
  loading,
}: {
  canManage: boolean
  loading: boolean
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader trail={TRAIL} title={t('plugins.admin.title')} />
      <SettingsBody>
        {loading ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <EmptyState
            icon={canManage ? 'puzzle' : 'lock'}
            title={
              canManage
                ? t('plugins.admin.page.notFound')
                : t('plugins.admin.onlyAdmins')
            }
            description={
              canManage
                ? t('plugins.admin.page.notFoundBody')
                : t('plugins.admin.onlyAdminsBody')
            }
            action={
              canManage ? (
                <Button
                  nativeButton={false}
                  render={<Link to="/settings/workspace/plugins" />}
                >
                  {t('plugins.admin.page.back')}
                </Button>
              ) : null
            }
          />
        )}
      </SettingsBody>
    </div>
  )
}

function PluginMeta({
  install,
  remote,
  trust,
}: {
  install: ExtensionWire
  remote: string | undefined
  trust: InstalledTrustView | undefined
}) {
  const { author, python } = install.manifest
  const signed = pluginTrust(trust)
  const host = remote ? URL.parse(remote)?.host : undefined

  return (
    <>
      <span>{install.version}</span>
      {author ? <span>{t('plugins.admin.by', { author })}</span> : null}
      {host ? (
        <span>{t('plugins.admin.runsRemote', { host })}</span>
      ) : python ? (
        <span>{t('plugins.admin.runsPython')}</span>
      ) : null}
      {signed ? <Status tone={signed.tone}>{signed.label}</Status> : null}
    </>
  )
}

function PluginState({
  install,
  problem,
  onFix,
}: {
  install: ExtensionWire
  problem: PluginProblem | null
  onFix: (fix: NonNullable<PluginProblem['fix']>) => void
}) {
  const off = install.status !== 'enabled'
  const fix = problem?.fix

  return (
    <>
      {off ? (
        <Notice tone={install.off_reason ? 'warn' : 'info'}>
          {install.off_reason === 'parts-were-off'
            ? t('plugins.admin.page.partsWereOff')
            : t('plugins.admin.page.off')}
        </Notice>
      ) : null}
      {problem ? (
        <div className="flex flex-wrap items-center gap-3">
          <Status tone={problem.tone}>{problem.label}</Status>
          {fix ? (
            <Button size="sm" variant="secondary" onClick={() => onFix(fix)}>
              {fix === 'setup'
                ? t('plugins.admin.fix.review')
                : fix === 'packages'
                  ? t('plugins.admin.fix.packages')
                  : t('plugins.admin.fix.setUp')}
            </Button>
          ) : null}
        </div>
      ) : null}
    </>
  )
}

function PluginMenu({
  name,
  remote,
  hasSetup,
  hasConnections,
  onOpen,
}: {
  name: string
  remote: boolean
  hasSetup: boolean
  hasConnections: boolean
  onOpen: (dialog: Exclude<Dialog, null>) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton
            icon="more"
            label={t('plugins.admin.page.more', { name })}
          />
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => onOpen('packages')}>
          {remote
            ? t('plugins.admin.runtime.remoteButton')
            : t('plugins.admin.runtime.button')}
        </DropdownMenuItem>
        {hasConnections ? (
          <DropdownMenuItem onClick={() => onOpen('connections')}>
            {t('plugins.admin.connections.button')}
          </DropdownMenuItem>
        ) : null}
        {hasSetup ? (
          <DropdownMenuItem onClick={() => onOpen('setup')}>
            {t('plugins.admin.setup.review')}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={() => onOpen('remove')}>
          {t('plugins.admin.remove')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function PluginActivity({ extensionId }: { extensionId: string }) {
  const logs = useQuery({
    queryKey: pluginRunLogsQueryKey(extensionId),
    queryFn: () => listPluginRunLogs(client, extensionId),
  })

  if (logs.isLoading) return <Skeleton className="h-32 w-full" />

  if (logs.isError)
    return <Notice tone="bad">{t('plugins.admin.logs.loadError')}</Notice>

  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption text-fg-muted">
        {t('plugins.admin.logs.intro')}
      </p>
      <PluginRunList runs={logs.data ?? []} />
    </div>
  )
}
