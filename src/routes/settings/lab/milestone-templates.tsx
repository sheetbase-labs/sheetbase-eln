import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { MilestoneTemplatesPanel } from '#/components/settings/milestone-templates-panel'
import { SettingsHeader } from '#/components/settings/settings-page'
import { t } from '#/copy'
import { isWorkspaceWriterRole } from '#/lib/workspace-roles'

export const Route = createFileRoute('/settings/lab/milestone-templates')({
  validateSearch: (search) => {
    const template = z.string().catch('').parse(search.template)

    return template ? { template } : {}
  },
  component: MilestoneTemplateSettings,
})

function MilestoneTemplateSettings() {
  const { context } = Route.useRouteContext()
  const { template } = Route.useSearch()
  const navigate = Route.useNavigate()

  return (
    <>
      <SettingsHeader title={t('features.projectPlans.settings.title')}>
        {t('features.projectPlans.settings.intro')}
      </SettingsHeader>
      <MilestoneTemplatesPanel
        workspaceId={context.workspace?.id ?? ''}
        canManage={isWorkspaceWriterRole(context.workspace?.role)}
        selected={template}
        onSelect={(next) =>
          void navigate({
            search: next ? { template: next } : {},
            replace: true,
          })
        }
      />
    </>
  )
}
