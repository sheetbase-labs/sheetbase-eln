import { useCallback, useMemo, useRef, useState } from 'react'
import { createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'

import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { IconButton } from '#/components/ui/icon-button'
import {
  ConfirmDialog,
  ConfirmDialogAction,
  ConfirmDialogCancel,
  ConfirmDialogContent,
  ConfirmDialogDescription,
  ConfirmDialogFooter,
  ConfirmDialogHeader,
  ConfirmDialogTitle,
} from '#/components/ui/confirm-dialog'
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
} from '#/components/ui/dialog'
import { EmptyState } from '#/components/ui/empty-state'
import { Notice } from '#/components/ui/alert'
import { PluginDevLinkDialog } from '#/components/settings/plugin-dev-link-dialog'
import { PluginLogsDialog } from '#/components/settings/plugin-logs-dialog'
import { PluginRemoteKeyDialog } from '#/components/settings/plugin-remote-key-dialog'
import type { RemoteKey } from '#/components/settings/plugin-remote-key-dialog'
import { PluginSetupDialog } from '#/components/settings/plugin-setup-dialog'
import type { PluginSetupTarget } from '#/components/settings/plugin-setup-dialog'
import { PluginSignersDialog } from '#/components/settings/plugin-signers-dialog'
import {
  loadPluginTrust,
  pluginTrustQueryKey,
} from '#/lib/extensions/trust-client'
import type { InstalledTrustView } from '#/lib/extensions/trust-client'
import { PluginCatalogue } from '#/components/settings/plugin-catalogue'
import { pluginCatalogueQueryKey } from '#/lib/extensions/catalogue-client'
import type { CatalogueEntryView } from '#/lib/extensions/catalogue-client'
import { PluginInstallSetup } from '#/components/settings/plugin-install-setup'
import {
  listPluginSetups,
  pluginSetupQueryKey,
  setupStateNeedsReview,
} from '#/lib/plugin-setup'
import type { PluginSetupInfo } from '#/lib/plugin-setup'
import { SETUP_SECTIONS, labSetupPreviewSchema } from '#/lib/setup-file'
import {
  PluginRuntimeDialog,
  environmentTone,
} from '#/components/settings/plugin-runtime-dialog'
import { PYTHON_RUNNER_NOT_SET_UP } from '#/lib/extensions/runtime-config'
import { useBuiltInPlugins } from '#/lib/extensions/use-built-in-plugins'
import {
  PluginConnectionsDialog,
  connectionNeedsSetup,
} from '#/components/settings/plugin-connections-dialog'
import { Skeleton } from '#/components/ui/skeleton'
import { Tooltip } from '#/components/ui/tooltip'
import { Status } from '#/components/ui/status'
import { toast } from '#/components/ui/sonner'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import {
  SettingsBody,
  SettingsHeader,
  CheckRow,
} from '#/components/settings/settings-page'
import { t } from '#/copy'
import { createDataClient } from '#/lib/data-client'
import {
  disableExtension,
  enableExtension,
  extensionQueryKeys,
  listExtensions,
  removeExtension,
  setExtensionPointEnabled,
} from '#/lib/extensions/client'
import type { ExtensionWire } from '#/lib/extensions/client'
import {
  connectionsQueryKey,
  listConnections,
} from '#/lib/extensions/outgoing-client'
import type { ConnectionWire } from '#/lib/extensions/outgoing-client'
import {
  listPluginRuntime,
  pluginRuntimeQueryKey,
} from '#/lib/extensions/runtime-client'
import type { PluginRuntimeInfo } from '#/lib/extensions/runtime-config'
import { describeRunnerAdds } from '#/lib/extensions/runner-points'
import type { ExtensionAddDetail } from '#/lib/extensions/runner-points'
import type { PluginCheckResult } from '#/lib/extensions/install.server'
import type { ExtensionRunnerPoint } from '#/lib/extensions/points'
import { EXTENSION_SWITCH_POINTS } from '#/lib/extensions/points'
import { SectionHeading } from '#/components/ui/section-heading'

export const Route = createFileRoute('/settings/workspace/plugins')({
  component: Plugins,
})

const client = createDataClient()

const formatSize = (bytes: number) =>
  bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`

function addDetailLabel(detail: string) {
  // SAFETY: Both installed and checked plugins get these keys from describeRunnerAdds' fixed ExtensionAddDetail vocabulary.
  const key = detail as ExtensionAddDetail

  return t(`plugins.admin.access.${key}`)
}

function usePluginActions({
  workspaceId,
  onRemoved,
}: {
  workspaceId: string
  onRemoved: () => void
}) {
  const queryClient = useQueryClient()

  const refresh = async (): Promise<void> => {
    void queryClient.invalidateQueries({ queryKey: pluginRuntimeQueryKey })
    void queryClient.invalidateQueries({ queryKey: pluginSetupQueryKey })
    await queryClient.invalidateQueries({
      queryKey: extensionQueryKeys.extensions,
    })
  }

  const toggle = useMutation({
    mutationFn: (input: { install: ExtensionWire; on: boolean }) =>
      (input.on ? enableExtension : disableExtension)(client, {
        workspaceId,
        extensionId: input.install.id,
      }),
    onSuccess: (_row, input) => {
      toast(
        t(input.on ? 'plugins.admin.enabled' : 'plugins.admin.disabled', {
          name: input.install.name,
        }),
      )
      void refresh()
    },
    onError: () => toast.error(t('plugins.admin.couldNotChange')),
  })

  const togglePoint = useMutation({
    mutationFn: (input: {
      install: ExtensionWire
      point: ExtensionRunnerPoint
      on: boolean
    }) =>
      setExtensionPointEnabled(client, {
        workspaceId,
        extensionId: input.install.id,
        point: input.point,
        enabled: input.on,
      }),
    onSuccess: (_row, input) => {
      toast(
        t(
          input.on
            ? 'plugins.admin.pointSwitchedOn'
            : 'plugins.admin.pointSwitchedOff',
          { point: t(`plugins.admin.points.${input.point}`) },
        ),
      )
      void refresh()
    },
    onError: () => toast.error(t('plugins.admin.couldNotChange')),
  })

  const remove = useMutation({
    mutationFn: (install: ExtensionWire) =>
      removeExtension(client, { workspaceId, extensionId: install.id }),
    onSuccess: (_row, install) => {
      toast(t('plugins.admin.removed', { name: install.name }))
      onRemoved()
      void refresh()
    },
    onError: () => toast.error(t('plugins.admin.couldNotChange')),
  })

  return { toggle, togglePoint, remove, refresh }
}

function usePluginSetups(workspaceId: string, canManage: boolean) {
  const [setupFor, setSetupFor] = useState<PluginSetupTarget | null>(null)

  const setups = useQuery({
    queryKey: [...pluginSetupQueryKey, workspaceId],
    queryFn: () => listPluginSetups(client),
    enabled: Boolean(workspaceId) && canManage,
  })

  const setupOf = (install: ExtensionWire) =>
    setups.data?.find((setup) => setup.extensionId === install.id)

  return { setupOf, setupFor, setSetupFor }
}

function RemovePluginDialog({
  removing,
  hasSetup,
  pending,
  onClose,
  onConfirm,
}: {
  removing: ExtensionWire | null
  hasSetup: boolean
  pending: boolean
  onClose: () => void
  onConfirm: (install: ExtensionWire) => void
}) {
  return (
    <ConfirmDialog
      open={removing !== null}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <ConfirmDialogContent>
        <ConfirmDialogHeader>
          <ConfirmDialogTitle>
            {t('plugins.admin.removeTitle', {
              name: removing?.name ?? '',
            })}
          </ConfirmDialogTitle>
          <ConfirmDialogDescription>
            {t('plugins.admin.removeBody')}
            {hasSetup ? ` ${t('plugins.admin.removeSetupKept')}` : ''}
          </ConfirmDialogDescription>
        </ConfirmDialogHeader>
        <ConfirmDialogFooter>
          <ConfirmDialogCancel disabled={pending}>
            {t('common.actions.cancel')}
          </ConfirmDialogCancel>
          <ConfirmDialogAction
            disabled={pending}
            onClick={() => removing && onConfirm(removing)}
          >
            {t('plugins.admin.removeConfirm')}
          </ConfirmDialogAction>
        </ConfirmDialogFooter>
      </ConfirmDialogContent>
    </ConfirmDialog>
  )
}

function PluginsList({
  loading,
  failed,
  rows,
  columns,
}: {
  loading: boolean
  failed: boolean
  rows: ExtensionWire[]
  columns: RegistryColumn<ExtensionWire>[]
}) {
  if (loading) return <Skeleton className="h-32 w-full" />

  if (failed) return <Notice tone="bad">{t('plugins.admin.loadError')}</Notice>

  if (rows.length === 0) {
    return (
      <EmptyState
        icon="plug"
        title={t('plugins.admin.emptyTitle')}
        description={t('plugins.admin.emptyBody')}
      />
    )
  }

  return (
    <TableBox>
      <RegistryGrid
        label={t('plugins.admin.title')}
        rows={rows}
        columns={columns}
        getRowId={(install) => install.id}
        selectable={false}
      />
    </TableBox>
  )
}

function Plugins() {
  const { context } = Route.useRouteContext()
  const workspaceId = context.workspace?.id ?? ''

  const canManage =
    context.workspace?.role === 'owner' || context.workspace?.role === 'admin'

  const [installOpen, setInstallOpen] = useState(false)
  const [signersOpen, setSignersOpen] = useState(false)
  const [devLinkOpen, setDevLinkOpen] = useState(false)
  const [removing, setRemoving] = useState<ExtensionWire | null>(null)
  const [settingsFor, setSettingsFor] = useState<ExtensionWire | null>(null)

  const [connectionsFor, setConnectionsFor] = useState<ExtensionWire | null>(
    null,
  )

  const [logsFor, setLogsFor] = useState<ExtensionWire | null>(null)

  const { setupOf, setupFor, setSetupFor } = usePluginSetups(
    workspaceId,
    canManage,
  )

  const installs = useQuery({
    queryKey: [...extensionQueryKeys.extensions, 'admin', workspaceId],
    queryFn: () => listExtensions(client),
    enabled: Boolean(workspaceId) && canManage,
  })

  const { runtime, connectionsOf, runtimeOf, trustOf } = usePluginConfiguration(
    {
      workspaceId,
      canManage,
    },
  )

  const { toggle, togglePoint, remove, refresh } = usePluginActions({
    workspaceId,
    onRemoved: () => setRemoving(null),
  })

  const busy = toggle.isPending || togglePoint.isPending
  const toggleMutate = toggle.mutate
  const pointMutate = togglePoint.mutate

  // Memoised: a new column list makes the table rebuild every cell, which
  // closes an open row menu whenever a query settles.
  const columns = useMemo(
    () =>
      pluginColumns({
        runtimeOf,
        connectionsOf,
        trustOf,
        busy,
        setupOf,
        onSetup: setSetupFor,
        onConnections: setConnectionsFor,
        onSettings: setSettingsFor,
        onLogs: setLogsFor,
        onToggle: (install, on) => toggleMutate({ install, on }),
        onPoint: (install, point, on) => pointMutate({ install, point, on }),
        onRemove: setRemoving,
      }),
    [
      runtimeOf,
      connectionsOf,
      trustOf,
      busy,
      setupOf,
      setSetupFor,
      toggleMutate,
      pointMutate,
    ],
  )

  if (!canManage) {
    return (
      <>
        <SettingsHeader title={t('plugins.admin.title')} />
        <div className="px-4 md:px-6">
          <EmptyState
            icon="lock"
            title={t('plugins.admin.onlyAdmins')}
            description={t('plugins.admin.onlyAdminsBody')}
          />
        </div>
      </>
    )
  }

  const rows = installs.data ?? []

  return (
    <>
      <SettingsHeader
        title={t('plugins.admin.title')}
        count={installs.data ? rows.length : undefined}
        actions={
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setDevLinkOpen(true)}
            >
              {t('plugins.admin.devLink.button')}
            </Button>
            <Tooltip content={t('plugins.admin.kitHint')}>
              <Button
                variant="secondary"
                icon="download"
                nativeButton={false}
                render={
                  <a
                    href="/api/plugins/kit"
                    download
                    aria-label={t('plugins.admin.kit')}
                  />
                }
              >
                {t('plugins.admin.kit')}
              </Button>
            </Tooltip>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setSignersOpen(true)}
            >
              {t('plugins.admin.signers.button')}
            </Button>
            <Button type="button" onClick={() => setInstallOpen(true)}>
              {t('plugins.admin.add')}
            </Button>
          </>
        }
      />
      <SettingsBody>
        <PluginsList
          loading={installs.isLoading}
          failed={installs.isError}
          rows={rows}
          columns={columns}
        />
      </SettingsBody>

      {connectionsFor ? (
        <PluginConnectionsDialog
          name={connectionsFor.name}
          connections={connectionsOf(connectionsFor)}
          onClose={() => setConnectionsFor(null)}
        />
      ) : null}

      <PluginDevLinkDialog open={devLinkOpen} onOpenChange={setDevLinkOpen} />

      <PluginSignersDialog open={signersOpen} onOpenChange={setSignersOpen} />

      <PluginLogsDialog target={logsFor} onClose={() => setLogsFor(null)} />

      {settingsFor ? (
        <PluginRuntimeDialog
          name={settingsFor.name}
          info={runtimeOf(settingsFor)}
          loading={runtime.isLoading}
          onClose={() => setSettingsFor(null)}
        />
      ) : null}

      <InstallDialog
        open={installOpen}
        onOpenChange={setInstallOpen}
        onInstalled={(message, setup) => {
          toast(message)
          setInstallOpen(false)
          void refresh()

          if (setup) setSetupFor(setup)
        }}
      />

      <PluginSetupDialog target={setupFor} onClose={() => setSetupFor(null)} />

      <RemovePluginDialog
        removing={removing}
        hasSetup={Boolean(removing && setupOf(removing))}
        pending={remove.isPending}
        onClose={() => setRemoving(null)}
        onConfirm={(install) => remove.mutate(install)}
      />
    </>
  )
}

function trustLabel(trust: InstalledTrustView): string {
  if (trust.state === 'verified')
    return t('plugins.admin.signers.signedBy', { signer: trust.signer })

  if (trust.state === 'key-not-trusted')
    return t('plugins.admin.signers.keyNotTrusted')

  if (trust.state === 'changed') return t('plugins.admin.signers.changed')

  return t('plugins.admin.signers.invalid')
}

function pluginColumns({
  runtimeOf,
  connectionsOf,
  trustOf,
  setupOf,
  onSetup,
  busy,
  onConnections,
  onSettings,
  onLogs,
  onToggle,
  onPoint,
  onRemove,
}: {
  runtimeOf: (install: ExtensionWire) => PluginRuntimeInfo | undefined
  connectionsOf: (install: ExtensionWire) => ConnectionWire[]
  trustOf: (install: ExtensionWire) => InstalledTrustView | undefined
  setupOf: (install: ExtensionWire) => PluginSetupInfo | undefined
  onSetup: (setup: PluginSetupInfo) => void
  busy: boolean
  onConnections: (install: ExtensionWire) => void
  onSettings: (install: ExtensionWire) => void
  onLogs: (install: ExtensionWire) => void
  onToggle: (install: ExtensionWire, on: boolean) => void
  onPoint: (
    install: ExtensionWire,
    point: ExtensionRunnerPoint,
    on: boolean,
  ) => void
  onRemove: (install: ExtensionWire) => void
}): RegistryColumn<ExtensionWire>[] {
  return [
    {
      id: 'plugin',
      header: t('plugins.admin.columns.plugin'),
      accessorFn: (install) => install.name,
      cell: ({ row }) => {
        const install = row.original
        const { description, author } = install.manifest

        const trust = trustOf(install)

        return (
          <span
            className="flex max-w-[28rem] flex-wrap items-baseline gap-x-2"
            title={description || undefined}
          >
            <span className="truncate font-medium text-fg">{install.name}</span>
            <span className="text-caption text-fg-muted">
              {install.version}
              {author ? ` · ${t('plugins.admin.by', { author })}` : ''}
            </span>
            {trust && trust.state !== 'unsigned' ? (
              <Status tone={trust.state === 'verified' ? 'ok' : 'warn'}>
                {trustLabel(trust)}
              </Status>
            ) : null}
          </span>
        )
      },
    },
    {
      id: 'status',
      header: t('plugins.admin.columns.status'),
      accessorFn: (install) => install.status,
      cell: ({ row }) => {
        const install = row.original
        const runtime = runtimeOf(install)

        return (
          <span className="flex items-center gap-2">
            <Status tone={install.status === 'enabled' ? 'ok' : 'draft'}>
              {t(`plugins.admin.status.${install.status}`)}
            </Status>
            {runtime && runtime.requirements.length > 0 ? (
              <Status tone={environmentTone[runtime.environment.state]}>
                {runtime.environment.error?.startsWith(PYTHON_RUNNER_NOT_SET_UP)
                  ? t('plugins.admin.runtime.noRunner')
                  : `${t('plugins.admin.runtime.packages')}: ${t(
                      `plugins.admin.runtime.state.${runtime.environment.state}`,
                    ).toLowerCase()}`}
              </Status>
            ) : null}
            <PluginSetupChip setup={setupOf(install)} onSetup={onSetup} />
            {connectionsOf(install).some(connectionNeedsSetup) ? (
              <button type="button" onClick={() => onConnections(install)}>
                <Status tone="warn">
                  {t('plugins.admin.connections.needsSetup')}
                </Status>
              </button>
            ) : null}
          </span>
        )
      },
    },
    {
      id: 'adds',
      header: t('plugins.admin.columns.adds'),
      enableSorting: false,
      cell: ({ row }) => {
        const install = row.original
        const adds = describeRunnerAdds(install.manifest)
        const disabledPoints = new Set(install.disabled_points)

        if (adds.length === 0) return <span className="text-fg-muted">—</span>

        return (
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {adds.map((group) => {
              const label = t(`plugins.admin.points.${group.point}`)

              const items = group.items
                .map((item) => `${item.title} · ${addDetailLabel(item.detail)}`)
                .join('\n')

              return (
                <CheckRow
                  key={group.point}
                  aria-label={t('plugins.admin.pointSwitch', {
                    point: label,
                    name: install.name,
                  })}
                  checked={!disabledPoints.has(group.point)}
                  disabled={busy}
                  onCheckedChange={(next) =>
                    onPoint(install, group.point, next === true)
                  }
                  title={
                    <span
                      className="font-medium"
                      title={`${t(`plugins.admin.pointHint.${group.point}`)}\n${items}`}
                    >
                      {label}
                    </span>
                  }
                />
              )
            })}
          </span>
        )
      },
    },
    {
      id: 'actions',
      header: t('plugins.admin.columns.actions'),
      enableHiding: false,
      meta: { headerClassName: 'text-right', cellClassName: 'text-right' },
      cell: ({ row }) => {
        const install = row.original
        const on = install.status === 'enabled'

        return (
          <span className="flex items-center justify-end gap-1 whitespace-nowrap">
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => onToggle(install, !on)}
            >
              {on ? t('plugins.admin.turnOff') : t('plugins.admin.turnOn')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <IconButton
                    icon="more"
                    label={t('plugins.admin.columns.actions')}
                  />
                }
              />
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => onSettings(install)}>
                  {runtimeOf(install)?.remote
                    ? t('plugins.admin.runtime.remoteButton')
                    : t('plugins.admin.runtime.button')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onLogs(install)}>
                  {t('plugins.admin.logs.button')}
                </DropdownMenuItem>
                {setupOf(install) ? (
                  <DropdownMenuItem onClick={() => onSetup(setupOf(install)!)}>
                    {t('plugins.admin.setup.review')}
                  </DropdownMenuItem>
                ) : null}
                {connectionsOf(install).length > 0 ? (
                  <DropdownMenuItem onClick={() => onConnections(install)}>
                    {t('plugins.admin.connections.button')}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  disabled={busy}
                  onClick={() => onRemove(install)}
                >
                  {t('plugins.admin.remove')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        )
      },
    },
  ]
}

function PluginSetupChip({
  setup,
  onSetup,
}: {
  setup: PluginSetupInfo | undefined
  onSetup: (setup: PluginSetupInfo) => void
}) {
  if (!setup || !setupStateNeedsReview(setup.state)) return null

  return (
    <button type="button" onClick={() => onSetup(setup)}>
      <Status tone="warn">
        {setup.state === 'new'
          ? t('plugins.admin.setup.statusNew')
          : t('plugins.admin.setup.statusChanged')}
      </Status>
    </button>
  )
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
      point: z.enum(EXTENSION_SWITCH_POINTS),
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
      {step.kind === 'problems' ? (
        <Notice tone="bad" title={t('plugins.admin.install.problems')}>
          <ul className="list-disc pl-4">
            {step.problems.slice(0, 6).map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </Notice>
      ) : null}
    </>
  )
}

function InstallDialog({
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

function usePluginConfiguration({
  workspaceId,
  canManage,
}: {
  workspaceId: string
  canManage: boolean
}) {
  useBuiltInPlugins(workspaceId || null, canManage ? 'admin' : '', {
    always: true,
  })

  const runtime = useQuery({
    queryKey: [...pluginRuntimeQueryKey, workspaceId],
    queryFn: listPluginRuntime,
    enabled: Boolean(workspaceId) && canManage,
    refetchInterval: (query) =>
      query.state.data?.some((info) => info.environment.state === 'building')
        ? 4000
        : false,
  })

  const connections = useQuery({
    queryKey: [...connectionsQueryKey, workspaceId],
    queryFn: listConnections,
    enabled: Boolean(workspaceId) && canManage,
  })

  const trust = useQuery({
    queryKey: [...pluginTrustQueryKey, workspaceId],
    queryFn: loadPluginTrust,
    enabled: Boolean(workspaceId),
  })

  const trustList = trust.data?.installed
  const connectionList = connections.data
  const runtimeList = runtime.data

  const connectionsOf = useCallback(
    (install: ExtensionWire): ConnectionWire[] =>
      connectionList?.filter((entry) => entry.extensionId === install.id) ?? [],
    [connectionList],
  )

  const runtimeOf = useCallback(
    (install: ExtensionWire): PluginRuntimeInfo | undefined =>
      runtimeList?.find((info) => info.extensionId === install.id),
    [runtimeList],
  )

  const trustOf = useCallback(
    (install: ExtensionWire): InstalledTrustView | undefined =>
      trustList?.find((entry) => entry.key === install.key)?.trust,
    [trustList],
  )

  return { runtime, connectionsOf, runtimeOf, trustOf }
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
