import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { RecordWorkflowsPanel } from '#/components/settings/record-workflows/panel'
import { SettingsHeader } from '#/components/settings/settings-page'
import { t } from '#/copy'
import { OVERVIEW_ALL } from '#/lib/record-workflows'

/**
 * Settings → Lab setup → Workflows: the statuses each kind of record moves
 * through and what has to happen before it is done. Only roles with the
 * Workflows area open it; the database refuses everyone else too.
 */
export const Route = createFileRoute('/settings/lab/record-workflows')({
  validateSearch: (search) => {
    const kind = z.string().catch('').parse(search.kind)

    return kind ? { kind } : {}
  },
  component: RecordWorkflowSettings,
})

function RecordWorkflowSettings() {
  const { context } = Route.useRouteContext()
  const { kind } = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <>
      <SettingsHeader title={t('features.recordWorkflows.page.title')}>
        {t('features.recordWorkflows.page.intro')}
      </SettingsHeader>
      <RecordWorkflowsPanel
        workspaceId={context.workspace?.id ?? ''}
        role={context.workspace?.role}
        selected={kind ?? OVERVIEW_ALL}
        onSelect={(next) =>
          void navigate({ search: { kind: next }, replace: true })
        }
      />
    </>
  )
}
