import { useCallback } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useInstantSetting } from '#/components/settings/use-instant-setting'
import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'
import { createDataClient } from '#/lib/data-client'
import {
  disableExtension,
  enableExtension,
  extensionQueryKeys,
  listExtensions,
  removeExtension,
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
import {
  loadPluginTrust,
  pluginTrustQueryKey,
} from '#/lib/extensions/trust-client'
import type { InstalledTrustView } from '#/lib/extensions/trust-client'
import { useBuiltInPlugins } from '#/lib/extensions/use-built-in-plugins'
import { listPluginSetups, pluginSetupQueryKey } from '#/lib/plugin-setup'
import type { PluginSetupInfo } from '#/lib/plugin-setup'

const client = createDataClient()

/**
 * Everything the plugins list and a plugin's page read and change: the
 * installs, their packages, connections and lab setup, and switching one on,
 * off or removing it.
 */
export function usePluginAdmin(workspaceId: string, canManage: boolean) {
  const queryClient = useQueryClient()
  const enabled = Boolean(workspaceId) && canManage

  useBuiltInPlugins(workspaceId || null, canManage ? 'admin' : '', {
    always: true,
  })

  const installs = useQuery({
    queryKey: [...extensionQueryKeys.extensions, 'admin', workspaceId],
    queryFn: () => listExtensions(client),
    enabled,
  })

  const runtime = useQuery({
    queryKey: [...pluginRuntimeQueryKey, workspaceId],
    queryFn: listPluginRuntime,
    enabled,
    refetchInterval: (query) =>
      query.state.data?.some((info) => info.environment.state === 'building')
        ? 4000
        : false,
  })

  const connections = useQuery({
    queryKey: [...connectionsQueryKey, workspaceId],
    queryFn: listConnections,
    enabled,
  })

  const trust = useQuery({
    queryKey: [...pluginTrustQueryKey, workspaceId],
    queryFn: loadPluginTrust,
    enabled: Boolean(workspaceId),
  })

  const setups = useQuery({
    queryKey: [...pluginSetupQueryKey, workspaceId],
    queryFn: () => listPluginSetups(client),
    enabled,
  })

  const runtimeOf = useCallback(
    (install: ExtensionWire): PluginRuntimeInfo | undefined =>
      runtime.data?.find((info) => info.extensionId === install.id),
    [runtime.data],
  )

  const connectionsOf = useCallback(
    (install: ExtensionWire): ConnectionWire[] =>
      connections.data?.filter((entry) => entry.extensionId === install.id) ??
      [],
    [connections.data],
  )

  const trustOf = useCallback(
    (install: ExtensionWire): InstalledTrustView | undefined =>
      trust.data?.installed.find((entry) => entry.key === install.key)?.trust,
    [trust.data],
  )

  const setupOf = useCallback(
    (install: ExtensionWire): PluginSetupInfo | undefined =>
      setups.data?.find((setup) => setup.extensionId === install.id),
    [setups.data],
  )

  const refresh = useCallback(async (): Promise<void> => {
    void queryClient.invalidateQueries({ queryKey: pluginRuntimeQueryKey })
    void queryClient.invalidateQueries({ queryKey: pluginSetupQueryKey })
    void queryClient.invalidateQueries({ queryKey: pluginTrustQueryKey })
    await queryClient.invalidateQueries({
      queryKey: extensionQueryKeys.extensions,
    })
  }, [queryClient])

  // The switch moves on the click; a refusal puts it back with the reason.
  const toggle = useInstantSetting<
    ExtensionWire[],
    { install: ExtensionWire; on: boolean },
    unknown
  >({
    queryKey: [...extensionQueryKeys.extensions, 'admin', workspaceId],
    apply: (rows, input) =>
      rows.map((row) =>
        row.id === input.install.id
          ? { ...row, status: input.on ? 'enabled' : 'disabled' }
          : row,
      ),
    save: (input) =>
      (input.on ? enableExtension : disableExtension)(client, {
        workspaceId,
        extensionId: input.install.id,
      }),
    onSaved: (_row, input) =>
      toast(
        t(input.on ? 'plugins.admin.enabled' : 'plugins.admin.disabled', {
          name: input.install.name,
        }),
      ),
    invalidates: () => [extensionQueryKeys.extensions, pluginRuntimeQueryKey],
    describeError: () => t('plugins.admin.couldNotChange'),
  })

  const remove = useMutation({
    mutationFn: (install: ExtensionWire) =>
      removeExtension(client, { workspaceId, extensionId: install.id }),
    onSuccess: (_row, install) => {
      toast(t('plugins.admin.removed', { name: install.name }))
      void queryClient.invalidateQueries({
        queryKey: extensionQueryKeys.extensions,
      })
      void queryClient.invalidateQueries({ queryKey: pluginSetupQueryKey })
    },
    onError: () => toast.error(t('plugins.admin.couldNotChange')),
  })

  return {
    installs,
    runtimeLoading: runtime.isLoading,
    runtimeOf,
    connectionsOf,
    setupOf,
    trustOf,
    toggle,
    remove,
    refresh,
  }
}
