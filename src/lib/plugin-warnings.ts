import { toast } from '#/components/ui/sonner'
import { t } from '#/copy'

import { PLUGIN_WARNINGS_HEADER } from './plugin-warnings-header'

export function pluginWarningsOf(response: Response): string[] {
  const raw = response.headers.get(PLUGIN_WARNINGS_HEADER)

  if (!raw) return []

  try {
    return decodeURIComponent(raw)
      .split(' | ')
      .map((line) => line.trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

export function announcePluginWarnings(response: Response): void {
  if (typeof window === 'undefined') return
  const warnings = pluginWarningsOf(response)

  if (warnings.length === 0) return
  window.setTimeout(() => {
    for (const message of warnings)
      toast.warning(t('plugins.recordPanel.warned', { message }), {
        duration: 10_000,
      })
  }, 600)
}
