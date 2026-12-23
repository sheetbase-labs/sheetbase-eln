import { createBackgroundSweep } from '../background-sweep.server'
import { sweepDevLinks } from './dev-link.server'

export const PLUGIN_DEV_LINK_SWEEP_INTERVAL_MS = 60_000

const sweep = createBackgroundSweep('plugin-dev-link')

/** Every minute: a live link that ran out stops running the plugins it brought in. */
export function startPluginDevLinkSweep(): void {
  sweep.start(async () => {
    await sweepDevLinks()
  }, PLUGIN_DEV_LINK_SWEEP_INTERVAL_MS)
}
