import { createFileRoute, redirect } from '@tanstack/react-router'

import { PluginWidgets } from '#/components/extensions/plugin-widgets'
import { LabSetupDialog } from '#/components/setup/lab-setup-dialog'
import { HomeQuiet } from '#/components/home/home-quiet'
import { signInRedirect } from '#/lib/sign-in-redirect'

import { homeGreeting, useHomeModel, useLabSetupPrompt } from './-home-model'
import {
  HomeBusySections,
  HomeFirstRunSections,
  HomeHeader,
  HomeInspectorFirstRun,
  HomeInspectorToday,
  HomeLoading,
  HomeUnavailable,
} from './-home-parts'

interface HomeSearch {
  setup?: true
}

export const Route = createFileRoute('/')({
  validateSearch: (search): HomeSearch => ({
    setup: search.setup === true || search.setup === '1' ? true : undefined,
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
  const { setup: forceSetup } = Route.useSearch()
  const model = useHomeModel({ context })

  const setup = useLabSetupPrompt({
    workspaceId: model.workspaceId,
    role: context.workspace?.role,
    forceSetup,
    workspaceQuery: model.workspaceQuery,
    skippedQuery: model.skippedQuery,
  })

  if (model.pageFailed) return <HomeUnavailable onRetry={model.retryAll} />

  if (model.homeQueries.some((query) => query.isPending)) return <HomeLoading />

  const header = (
    <HomeHeader
      greeting={homeGreeting(context.user.name, model.timeZone)}
      today={model.today}
      joinedToday={model.joinedToday}
      unavailable={model.unavailable}
      onRetryUnavailable={model.retryUnavailable}
    />
  )

  if (model.calm) {
    return (
      <HomeQuiet
        header={header}
        pace={model.pace === 'quiet' ? 'quiet' : 'near-quiet'}
        waiting={model.readWork.waiting}
        comingUp={model.comingUp}
        pickUp={model.readWork.pickUp}
        continueWorking={model.readWork.continueWorking}
        projects={model.approvals}
        todayBookings={model.readWork.todayBookings}
        freeInstruments={model.instrumentsFree}
        activity={model.readWork.activity}
        userId={model.userId}
        timeZone={model.timeZone}
      />
    )
  }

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
      <div className="flex min-w-0 flex-1 flex-col overflow-auto max-md:pb-20">
        {header}
        {model.showFirstRun ? (
          <HomeFirstRunSections
            workspaceId={model.workspaceId}
            workspaceName={model.headerWorkspaceName}
            userId={model.userId}
            email={context.user.email}
            role={model.onboarding?.workspace_role}
            setupSteps={model.setupSteps}
            progress={model.progress}
          />
        ) : (
          <HomeBusySections
            todayBookings={model.readWork.todayBookings}
            timeZone={model.timeZone}
            bookingsLoading={model.sectionLoading(model.bookingsQuery)}
            bookingsFailed={model.sectionFailed(model.bookingsQuery)}
            onRetryBookings={model.retrySection(model.bookingsQuery)}
            reviewCount={model.counts?.reviews}
            reviewsSettledEmpty={model.readWork.reviewsSettledEmpty}
            reviews={model.readWork.reviews}
            reviewsFailed={model.sectionFailed(
              model.reviewsQuery,
              model.seenQuery,
            )}
            onRetryReviews={model.retrySection(
              model.reviewsQuery,
              model.seenQuery,
            )}
            recents={model.recents}
          />
        )}
        <PluginWidgets />
      </div>

      {model.showFirstRun ? (
        <HomeInspectorFirstRun
          projects={model.projects}
          role={model.onboarding?.workspace_role}
          people={model.peopleQuery.data ?? []}
        />
      ) : (
        <HomeInspectorToday
          todayBookings={model.readWork.todayBookings}
          timeZone={model.timeZone}
          bookingsLoading={model.sectionLoading(model.bookingsQuery)}
          bookingsFailed={model.sectionFailed(model.bookingsQuery)}
          onRetryBookings={model.retrySection(model.bookingsQuery)}
          datasetIssues={model.readWork.datasetIssues}
          materials={model.readWork.materials}
          attentionLoading={model.sectionLoading(
            model.datasetIssuesQuery,
            model.materialsQuery,
            model.seenQuery,
          )}
          attentionFailed={model.sectionFailed(
            model.datasetIssuesQuery,
            model.materialsQuery,
            model.seenQuery,
          )}
          onRetryAttention={model.retrySection(
            model.datasetIssuesQuery,
            model.materialsQuery,
            model.seenQuery,
          )}
          activity={model.readWork.activity}
          activityLoading={model.sectionLoading(model.activityQuery)}
          activityFailed={model.sectionFailed(model.activityQuery)}
          onRetryActivity={model.retrySection(model.activityQuery)}
          userId={model.userId}
        />
      )}
    </div>
  )
}
