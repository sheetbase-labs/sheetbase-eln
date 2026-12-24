import type { Tone } from '#/components/ui/status'
import { t } from '#/copy'
import type { ExtensionWire } from '#/lib/extensions/client'
import { PYTHON_RUNNER_NOT_SET_UP } from '#/lib/extensions/runtime-config'
import type {
  PluginEnvironmentState,
  PluginRuntimeInfo,
} from '#/lib/extensions/runtime-config'
import { setupStateNeedsReview } from '#/lib/plugin-setup'
import type { PluginSetupInfo } from '#/lib/plugin-setup'
import type { ConnectionWire } from '#/lib/extensions/outgoing-client'
import type { InstalledTrustView } from '#/lib/extensions/trust-client'

export const environmentTone: Record<PluginEnvironmentState, Tone> = {
  none: 'none',
  building: 'progress',
  ready: 'ok',
  failed: 'bad',
  unavailable: 'warn',
}

export const connectionNeedsSetup = (connection: ConnectionWire) =>
  connection.settings.some((setting) => setting.required && !setting.isSet)

/**
 * The one thing wrong with a plugin, and where it is fixed. Setup waiting for
 * review shows whether the plugin is on or not; the rest only matter once it
 * is on.
 */
export interface PluginProblem {
  tone: Tone
  label: string
  fix: 'packages' | 'connections' | 'setup' | null
}

export function pluginProblem({
  install,
  runtime,
  connections,
  setup,
}: {
  install: Pick<ExtensionWire, 'status'>
  runtime: PluginRuntimeInfo | undefined
  connections: ConnectionWire[]
  setup: PluginSetupInfo | undefined
}): PluginProblem | null {
  if (install.status !== 'enabled') return setupProblem(setup)

  const environment = runtime?.environment

  if (runtime && runtime.requirements.length > 0 && environment) {
    if (environment.error?.startsWith(PYTHON_RUNNER_NOT_SET_UP))
      return {
        tone: 'bad',
        label: t('plugins.admin.runtime.noRunner'),
        fix: 'packages',
      }

    if (environment.state !== 'ready')
      return {
        tone: environmentTone[environment.state],
        label: `${t('plugins.admin.runtime.packages')}: ${t(
          `plugins.admin.runtime.state.${environment.state}`,
        ).toLowerCase()}`,
        fix: environment.state === 'building' ? null : 'packages',
      }
  }

  if (connections.some(connectionNeedsSetup))
    return {
      tone: 'warn',
      label: t('plugins.admin.connections.needsSetup'),
      fix: 'connections',
    }

  return setupProblem(setup)
}

function setupProblem(
  setup: PluginSetupInfo | undefined,
): PluginProblem | null {
  if (!setup || !setupStateNeedsReview(setup.state)) return null

  return {
    tone: 'warn',
    label:
      setup.state === 'new'
        ? t('plugins.admin.setup.statusNew')
        : t('plugins.admin.setup.statusChanged'),
    fix: 'setup',
  }
}

/** Who signed a plugin, or why its signature no longer holds; null when unsigned. */
export function pluginTrust(
  trust: InstalledTrustView | undefined,
): { tone: Tone; label: string } | null {
  if (!trust || trust.state === 'unsigned') return null

  if (trust.state === 'verified')
    return {
      tone: 'ok',
      label: t('plugins.admin.signers.signedBy', { signer: trust.signer }),
    }

  return {
    tone: 'warn',
    label:
      trust.state === 'key-not-trusted'
        ? t('plugins.admin.signers.keyNotTrusted')
        : trust.state === 'changed'
          ? t('plugins.admin.signers.changed')
          : t('plugins.admin.signers.invalid'),
  }
}
