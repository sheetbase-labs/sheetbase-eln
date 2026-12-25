import { SettingsAdd } from '#/components/shell/page-create'
import { useMemo, useState } from 'react'
import {
  Link,
  Outlet,
  createFileRoute,
  useNavigate,
} from '@tanstack/react-router'

import { useSectionListShown } from '#/lib/use-section-list-shown'
import { Icon } from '#/components/icons'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { PluginDevLinkDialog } from '#/components/settings/plugin-dev-link-dialog'
import { PluginInstallDialog } from '#/components/settings/plugin-install-dialog'
import { PluginMark } from '#/components/settings/plugin-mark'
import { PluginSetupDialog } from '#/components/settings/plugin-setup-dialog'
import type { PluginSetupTarget } from '#/components/settings/plugin-setup-dialog'
import { PluginSignersDialog } from '#/components/settings/plugin-signers-dialog'
import { pluginProblem, pluginTrust } from '#/components/settings/plugin-status'
import type { PluginProblem } from '#/components/settings/plugin-status'
import {
  SettingsBody,
  SettingsHeader,
} from '#/components/settings/settings-page'
import { ListLoadError } from '#/components/ui/list-load-error'
import { Button } from '#/components/ui/button'
import { EmptyState } from '#/components/ui/empty-state'
import { Skeleton } from '#/components/ui/skeleton'
import { toast } from '#/components/ui/sonner'
import { Status } from '#/components/ui/status'
import { Switch } from '#/components/ui/switch'
import { TableBox } from '#/components/ui/table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLinkItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { IconButton } from '#/components/ui/icon-button'
import { t } from '#/copy'
import { cn } from '#/lib/utils'
import type { ExtensionWire } from '#/lib/extensions/client'
import type { InstalledTrustView } from '#/lib/extensions/trust-client'
import { pluginAddsSummary } from '#/lib/extensions/plugin-summary'
import { usePluginAdmin } from '#/lib/extensions/use-plugin-admin'

export const Route = createFileRoute('/settings/workspace/plugins')({
  component: PluginsRoute,
})

function PluginsRoute() {
  const isIndex = useSectionListShown()

  return isIndex ? <Plugins /> : <Outlet />
}

function PluginsBody({
  loading,
  failure,
  onRetry,
  rows,
  columns,
  onOpen,
}: {
  loading: boolean
  failure: Error | null
  onRetry: () => void
  rows: ExtensionWire[]
  columns: RegistryColumn<ExtensionWire>[]
  onOpen: (install: ExtensionWire) => void
}) {
  if (loading) return <Skeleton className="h-32 w-full" />

  if (failure)
    return (
      <ListLoadError
        list={t('common.lists.plugins')}
        error={failure}
        onRetry={onRetry}
      />
    )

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
        sortable={false}
        rowHeight={64}
        onRowClick={onOpen}
      />
    </TableBox>
  )
}

function PluginsHeaderActions({
  onDevLink,
  onSigners,
  onAdd,
}: {
  onDevLink: () => void
  onSigners: () => void
  onAdd: () => void
}) {
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <IconButton
              variant="secondary"
              icon="more"
              label={t('plugins.admin.moreLabel')}
            />
          }
        />
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={onDevLink}>
            {t('plugins.admin.devLink.button')}
          </DropdownMenuItem>
          <DropdownMenuLinkItem
            icon="download"
            render={
              <a
                href="/api/plugins/kit"
                download
                aria-label={t('plugins.admin.kit')}
              />
            }
          >
            {t('plugins.admin.kit')}
          </DropdownMenuLinkItem>
          <DropdownMenuItem onClick={onSigners}>
            {t('plugins.admin.signers.button')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SettingsAdd label={t('plugins.admin.add')} onAdd={onAdd} />
    </>
  )
}

function Plugins() {
  const { context } = Route.useRouteContext()
  const workspaceId = context.workspace?.id ?? ''

  const canManage =
    context.workspace?.role === 'owner' || context.workspace?.role === 'admin'

  const navigate = useNavigate()
  const [installOpen, setInstallOpen] = useState(false)
  const [devLinkOpen, setDevLinkOpen] = useState(false)
  const [signersOpen, setSignersOpen] = useState(false)
  const [setupFor, setSetupFor] = useState<PluginSetupTarget | null>(null)

  const {
    installs,
    runtimeOf,
    connectionsOf,
    setupOf,
    trustOf,
    toggle,
    refresh,
  } = usePluginAdmin(workspaceId, canManage)

  const toggleMutate = toggle.run

  // Memoised: a new column list makes the table rebuild every cell.
  const columns = useMemo(
    () =>
      pluginColumns({
        problemOf: (install) =>
          pluginProblem({
            install,
            runtime: runtimeOf(install),
            connections: connectionsOf(install),
            setup: setupOf(install),
          }),
        trustOf,
        onToggle: (install, on) => toggleMutate({ install, on }),
      }),
    [runtimeOf, connectionsOf, setupOf, trustOf, toggleMutate],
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
          <PluginsHeaderActions
            onDevLink={() => setDevLinkOpen(true)}
            onSigners={() => setSignersOpen(true)}
            onAdd={() => setInstallOpen(true)}
          />
        }
      />
      <SettingsBody>
        <PluginsBody
          loading={installs.isLoading}
          failure={installs.error}
          onRetry={() => void installs.refetch()}
          rows={rows}
          columns={columns}
          onOpen={(install) =>
            void navigate({
              to: '/settings/workspace/plugins/$pluginKey',
              params: { pluginKey: install.key },
            })
          }
        />
      </SettingsBody>

      <PluginDevLinkDialog open={devLinkOpen} onOpenChange={setDevLinkOpen} />

      <PluginSignersDialog open={signersOpen} onOpenChange={setSignersOpen} />

      <PluginInstallDialog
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
    </>
  )
}

function PluginNameCell({
  install,
  problem,
  trust,
}: {
  install: ExtensionWire
  problem: PluginProblem | null
  trust: InstalledTrustView | undefined
}) {
  const signed = pluginTrust(trust)
  const { author, icon } = install.manifest
  const off = install.status !== 'enabled'

  return (
    <span className="flex min-w-0 items-center gap-3">
      <PluginMark icon={icon} />
      <span className="flex min-w-0 flex-col">
        <span className="flex min-w-0 items-baseline gap-2">
          <Link
            to="/settings/workspace/plugins/$pluginKey"
            params={{ pluginKey: install.key }}
            className="truncate font-medium text-fg"
            onClick={(event) => event.stopPropagation()}
          >
            {install.name}
          </Link>
          <span className="shrink-0 text-caption text-fg-muted max-md:hidden">
            {install.version}
            {author ? ` · ${author}` : ''}
          </span>
          {signed ? (
            <span className="shrink-0">
              <Status tone={signed.tone}>{signed.label}</Status>
            </span>
          ) : null}
        </span>
        <span
          className={cn(
            'truncate text-caption text-fg-muted',
            (off || problem) && 'max-md:hidden',
          )}
        >
          {pluginAddsSummary(install.manifest)}
        </span>
        {off || problem ? (
          <span className="md:hidden">
            <Status tone={problem?.tone ?? 'draft'}>
              {problem?.label ?? t(`plugins.admin.status.${install.status}`)}
            </Status>
          </span>
        ) : null}
      </span>
    </span>
  )
}

function PluginStatusCell({
  install,
  problem,
}: {
  install: ExtensionWire
  problem: PluginProblem | null
}) {
  const off = install.status !== 'enabled'

  if (!off && !problem) return null

  return (
    <span className="flex items-center gap-3">
      {off ? (
        <Status tone="draft">
          {t(`plugins.admin.status.${install.status}`)}
        </Status>
      ) : null}
      {problem ? <Status tone={problem.tone}>{problem.label}</Status> : null}
      {problem?.fix ? (
        <Button
          size="sm"
          variant="secondary"
          nativeButton={false}
          render={
            <Link
              to="/settings/workspace/plugins/$pluginKey"
              params={{ pluginKey: install.key }}
              search={{ fix: problem.fix }}
              onClick={(event) => event.stopPropagation()}
            />
          }
        >
          {problem.fix === 'setup'
            ? t('plugins.admin.fix.review')
            : problem.fix === 'packages'
              ? t('plugins.admin.fix.packages')
              : t('plugins.admin.fix.setUp')}
        </Button>
      ) : null}
    </span>
  )
}

function pluginColumns({
  problemOf,
  trustOf,
  onToggle,
}: {
  problemOf: (install: ExtensionWire) => PluginProblem | null
  trustOf: (install: ExtensionWire) => InstalledTrustView | undefined
  onToggle: (install: ExtensionWire, on: boolean) => void
}): RegistryColumn<ExtensionWire>[] {
  return [
    {
      id: 'plugin',
      header: t('plugins.admin.columns.plugin'),
      accessorFn: (install) => install.name,
      meta: { grow: true },
      cell: ({ row }) => (
        <PluginNameCell
          install={row.original}
          problem={problemOf(row.original)}
          trust={trustOf(row.original)}
        />
      ),
    },
    {
      // Not `status`, so the list does not pin it: on a phone it hides and
      // the plugin's own cell says what is wrong instead.
      id: 'problem',
      header: t('plugins.admin.columns.status'),
      meta: {
        headerClassName: 'max-md:hidden',
        cellClassName: 'max-md:hidden',
      },
      cell: ({ row }) => (
        <PluginStatusCell
          install={row.original}
          problem={problemOf(row.original)}
        />
      ),
    },
    {
      // `actions` keeps the switch pinned at the end on a narrow screen.
      id: 'actions',
      header: t('plugins.admin.columns.on'),
      enableHiding: false,
      meta: { headerClassName: 'text-right', cellClassName: 'text-right' },
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-3">
          <Switch
            aria-label={t('plugins.admin.switchLabel', {
              name: row.original.name,
            })}
            checked={row.original.status === 'enabled'}
            onClick={(event) => event.stopPropagation()}
            onCheckedChange={(next) => onToggle(row.original, next)}
          />
          <Icon name="chevronRight" className="text-fg-faint" />
        </span>
      ),
    },
  ]
}
