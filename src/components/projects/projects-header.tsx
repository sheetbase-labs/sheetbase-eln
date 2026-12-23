import { Button } from '#/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import { Tabs } from '#/components/ui/tabs'
import { Icon } from '#/components/icons'
import { cn } from '#/lib/utils'
import { t } from '#/copy'

import { tabLabel, tabs } from './projects-page-model'
import type { ProjectsSearch, ProjectsTab } from './projects-page-model'

export function ProjectsHeader({
  hasProjects,
  loading,
  canCreate,
  createDisabledReason,
  onImport,
  onTab,
  tab,
  counts,
  search,
}: {
  hasProjects: boolean
  loading: boolean
  canCreate: boolean
  createDisabledReason: string | null
  onImport: () => void
  onTab: (tab: ProjectsTab) => void
  tab: ProjectsTab
  counts: Map<ProjectsTab, number>
  search: ProjectsSearch
}) {
  const linkFor = (tabKey: ProjectsTab) => ({
    to: '/projects' as const,
    search: { ...search, tab: tabKey === 'all' ? undefined : tabKey },
  })

  const importButton = (
    <Button
      className="max-md:hidden"
      disabled={!canCreate || loading}
      title={createDisabledReason ?? undefined}
      onClick={onImport}
    >
      {t('projects.projectImport.button')}
    </Button>
  )

  return (
    <header
      className={cn(
        'flex flex-col gap-1 border-b border-border bg-surface px-4 pt-3 md:px-6 md:pt-4',
        !hasProjects && 'pb-3',
      )}
    >
      <div
        className={cn(
          'flex items-center gap-2 max-md:flex-wrap',
          hasProjects ? 'md:contents' : 'min-h-7',
        )}
      >
        {/* The pane header already prints the name on a desktop pane, as on
            every other list; on a phone this is the visible title. */}
        <h1 className="text-title max-md:text-[18px] max-md:leading-6 md:sr-only">
          {t('projects.projectsPage.title')}
        </h1>
        {hasProjects ? null : (
          <>
            <span className="flex-1" />
            {importButton}
          </>
        )}
      </div>
      {hasProjects ? (
        <>
          <div className="flex items-center gap-2 max-lg:hidden">
            <Tabs
              mode="url"
              value={tab}
              className="-mx-4 min-w-0 flex-1 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:px-0"
              label={t('projects.projectsPage.views')}
              items={tabs.map((tabKey) => ({
                key: tabKey,
                label: tabLabel(tabKey),
                count: counts.get(tabKey) ?? 0,
                link: linkFor(tabKey),
              }))}
            />
            {importButton}
          </div>
          {/* Three tabs plus the "More" menu are wider than the column at
              400 % zoom, and the row had no way to scroll, so "More" sat
              past the viewport (QA4-zoom-projects). */}
          <div className="flex flex-wrap items-center gap-5 lg:hidden md:pr-0">
            <Tabs
              mode="url"
              value={tab}
              label={t('projects.projectsPage.views')}
              items={tabs.slice(0, 3).map((tabKey) => ({
                key: tabKey,
                label: tabLabel(tabKey),
                count: counts.get(tabKey) ?? 0,
                link: linkFor(tabKey),
              }))}
            />
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="quiet" />}>
                {t('common.actions.more')} <Icon name="chevronDown" size={12} />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {tabs.slice(3).map((tabKey) => (
                  <DropdownMenuItem key={tabKey} onClick={() => onTab(tabKey)}>
                    {tabLabel(tabKey)} {counts.get(tabKey) ?? 0}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <span className="flex-1 max-md:hidden" />
            {importButton}
          </div>
        </>
      ) : null}
    </header>
  )
}
