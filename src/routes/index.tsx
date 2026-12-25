import { createFileRoute, redirect } from '@tanstack/react-router'

import { PluginWidgets } from '#/components/extensions/plugin-widgets'
import { HomeDay } from '#/components/home/home-day'
import { HomeProjects } from '#/components/home/home-projects'
import { HomeQueue } from '#/components/home/home-queue'
import { LabSetupDialog } from '#/components/setup/lab-setup-dialog'
import { Tabs } from '#/components/ui/tabs'
import { t } from '#/copy'
import { HOME_VIEWS, homeViewSchema, useHomeView } from '#/lib/home-view'
import type { HomeView } from '#/lib/home-view'
import { signInRedirect } from '#/lib/sign-in-redirect'

import { homeGreeting, useHomeModel, useLabSetupPrompt } from './-home-model'
import {
  HomeActivity,
  HomeFirstRunSections,
  HomeHeader,
  HomeInspectorFirstRun,
  HomeLoading,
  HomeUnavailable,
} from './-home-parts'

interface HomeSearch {
  setup?: true
  view?: HomeView
}

export const Route = createFileRoute('/')({
  validateSearch: (search): HomeSearch => ({
    setup: search.setup === true || search.setup === '1' ? true : undefined,
    view: homeViewSchema.parse(search.view),
  }),
  beforeLoad: async ({ context: rootContext, location }) => {
    const context = rootContext.auth

    if (!context) {
      throw redirect(signInRedirect(location))
    }

    if (context.workspace?.role === 'client_viewer') {
      throw redirect({ to: '/client-portal' })
    }

    return { context }
  },
  component: Home,
})

export function Home() {
  const { context } = Route.useRouteContext()
  const search = Route.useSearch()
  const view = useHomeView(search.view)
  const model = useHomeModel({ context, view })

  const setup = useLabSetupPrompt({
    workspaceId: model.workspaceId,
    role: context.workspace?.role,
    forceSetup: search.setup,
    workspaceQuery: model.workspaceQuery,
    skippedQuery: model.skippedQuery,
  })

  if (model.pageFailed) return <HomeUnavailable onRetry={model.retryAll} />

  if (model.homeQueries.some((query) => query.isPending)) return <HomeLoading />

  const waiting = model.plan.tasks.filter(
    (task) => task.kind !== 'milestone',
  ).length

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      {setup.open ? (
        <LabSetupDialog
          workspaceId={model.workspaceId!}
          workspaceName={context.workspace?.name ?? ''}
          currentTimeZone={model.workspaceQuery.data?.timezone}
          ownEmail={context.user.email}
          onClose={setup.close}
        />
      ) : null}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <HomeHeader
          greeting={homeGreeting(context.user.name, model.timeZone)}
          today={model.today}
          joinedToday={model.joinedToday}
          unavailable={model.unavailable}
          onRetryUnavailable={model.retryUnavailable}
          tabs={
            model.showFirstRun ? undefined : (
              <Tabs
                mode="url"
                label={t('projects.home.views.label')}
                value={view}
                phoneKeep={HOME_VIEWS.length}
                items={HOME_VIEWS.map((key) => ({
                  key,
                  label: t(`projects.home.views.${key}`),
                  count: key === 'queue' && waiting > 0 ? waiting : undefined,
                  link: { to: '/', search: { view: key } },
                }))}
              />
            )
          }
        />
        {model.showFirstRun ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-auto max-md:pb-20">
            <HomeFirstRunSections
              workspaceId={model.workspaceId}
              workspaceName={model.headerWorkspaceName}
              userId={model.userId}
              email={context.user.email}
              role={model.onboarding?.workspace_role}
              setupSteps={model.setupSteps}
              progress={model.progress}
            />
            <PluginWidgets />
          </div>
        ) : view === 'queue' ? (
          <HomeQueue
            tasks={model.plan.tasks}
            recents={model.recents}
            reviewCount={model.counts?.reviews}
          />
        ) : view === 'day' ? (
          <HomeDay
            tasks={model.plan.tasks}
            bookings={model.readWork.calendarBookings}
            describe={model.plan.describeBooking}
            freeNow={model.plan.freeNow}
            now={model.now}
            timeZone={model.timeZone}
          >
            <PluginWidgets />
          </HomeDay>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-auto max-md:pb-20">
            <HomeProjects
              lanes={model.plan.lanes}
              now={model.now}
              timeZone={model.timeZone}
              userId={model.userId}
            />
            <HomeActivity
              activity={model.readWork.activity}
              userId={model.userId}
              timeZone={model.timeZone}
            />
          </div>
        )}
      </div>

      {model.showFirstRun ? (
        <HomeInspectorFirstRun
          projects={model.projects}
          role={model.onboarding?.workspace_role}
          people={model.peopleQuery.data ?? []}
        />
      ) : null}
    </div>
  )
}
