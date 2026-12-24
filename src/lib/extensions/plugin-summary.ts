import { t } from '#/copy'

import type { ExtensionManifest } from './manifest'
import { describeRunnerAdds } from './runner-points'

/** "Record panels, Field types, Actions and 4 more": what a plugin adds, in one line. */
export function pluginAddsSummary(
  manifest: ExtensionManifest,
  shown = 3,
): string {
  const labels = describeRunnerAdds(manifest).map((group) =>
    t(`plugins.admin.points.${group.point}`),
  )

  if (labels.length === 0) return t('plugins.admin.addsNothing')

  if (labels.length <= shown + 1) return labels.join(', ')

  return t('plugins.admin.andMore', {
    list: labels.slice(0, shown).join(', '),
    count: String(labels.length - shown),
  })
}
