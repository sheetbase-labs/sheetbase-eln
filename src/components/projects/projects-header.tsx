import { Button } from '#/components/ui/button'
import { ListHeader } from '#/components/inventory/list'
import { Tabs } from '#/components/ui/tabs'
import { t } from '#/copy'

import { tabLabel, tabs } from './projects-page-model'
import type { ProjectsSearch, ProjectsTab } from './projects-page-model'

export function ProjectsHeader({
  hasProjects,
  loading,
  canCreate,
  createDisabledReason,
  onImport,
  tab,
  counts,
  search,
}: {
  hasProjects: boolean
  loading: boolean
  canCreate: boolean
  createDisabledReason: string | null
  onImport: () => void
  tab: ProjectsTab
  counts: Map<ProjectsTab, number>
  search: ProjectsSearch
}) {
  return (
    <ListHeader
      title={t('projects.projectsPage.title')}
      actions={
        <Button
          disabled={!canCreate || loading}
          title={createDisabledReason ?? undefined}
          onClick={onImport}
        >
          {t('projects.projectImport.button')}
        </Button>
      }
      tabs={
        hasProjects ? (
          <Tabs
            mode="url"
            value={tab}
            label={t('projects.projectsPage.views')}
            items={tabs
              .filter((key) => key !== 'inprogress' && key !== 'inreview')
              .map((tabKey) => ({
                key: tabKey,
                label: tabLabel(tabKey),
                count: counts.get(tabKey) ?? 0,
                link: {
                  to: '/projects' as const,
                  search: {
                    ...search,
                    tab: tabKey === 'all' ? undefined : tabKey,
                  },
                },
              }))}
          />
        ) : undefined
      }
    />
  )
}
