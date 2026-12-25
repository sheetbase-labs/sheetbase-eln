import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import {
  fetchProjectSummaries,
  fetchWorkspaceMemberIdentities,
  useWorkspaceMemberNames,
} from '#/components/projects/project-data'
import {
  addDays,
  fetchCalendarBookings,
  fetchCalendarInstruments,
  fetchCalendarResources,
  isSameDayInZone,
  toCalendarBooking,
} from '#/lib/calendar'
import type { CalendarBooking, CalendarBookingWire } from '#/lib/calendar'
import { notebookDataClient } from '#/lib/notebook-data'
import { fetchRecentItems } from '#/lib/recents'
import {
  fetchWorkspaceCertifications,
  isCurrentStatement,
  signatureCertificationDataClient,
} from '#/lib/signature-certification'
import {
  BOOKKEEPING_ENTITIES,
  describeAuditEvent,
  fetchAuditEvents,
  isRoutineAuditCheck,
} from '#/lib/audit-history'
import {
  HOME_PLAN_DAYS,
  fetchHomeExperiments,
  fetchHomeMilestones,
  fetchHomeProjects,
  fetchMyBookingIds,
  freeInstruments,
  homeIsoDay,
  homeTasks,
  projectLanes,
  timelineWindow,
} from '#/lib/home-plan'
import type { HomeView } from '#/lib/home-view'
import {
  fetchHomeCounts,
  fetchHomeDatasetIssues,
  fetchHomeMaterials,
  fetchHomePeople,
  fetchHomeReviews,
  hasOpenedHomeProject,
  homeAssignedProjects,
  homeDayRange,
  homeDueLabel,
} from '#/lib/home-data'
import {
  fetchLabSetupSkipped,
  rememberSetupSkipped,
  setupWasSkipped,
  skipLabSetup,
} from '#/lib/lab-setup'
import {
  fetchWorkspaceGeneral,
  workspaceGeneralQueryKey,
} from '#/lib/workspace-general'
import {
  fetchMyOnboardingState,
  fetchMyProjectAssignments,
  workspaceAccessKeys,
} from '#/lib/workspace-access'
import { fetchSeenItemKeys, workItemsQueryKeys } from '#/lib/work-items/data'
import { needsAction } from '#/lib/work-items/predicate'
import { useDisplayTimeZone } from '#/lib/display-time-zone'
import { now as appNow } from '#/lib/clock'
import { t } from '#/copy'
import type { CurrentContext } from '#/lib/current-user'

import {
  firstRunProgress,
  firstRunSteps,
  unavailableSections,
} from './-home-first-run'
import { formatLongDay, formatTime } from '#/lib/format-date'

export const HOME_ACTIVITY_ROWS = 6
export const HOME_ACTIVITY_READ = 24

const EMPTY_SEEN: ReadonlySet<string> = new Set()

export function useHomeBaseReads({
  workspaceId,
  userId,
}: {
  workspaceId: string | undefined
  userId: string
}) {
  const reviewsQuery = useQuery({
    queryKey: ['home-reviews', workspaceId, userId],
    queryFn: () => fetchHomeReviews(notebookDataClient, userId),
    enabled: Boolean(workspaceId),
  })

  const materialsQuery = useQuery({
    queryKey: ['home-materials', workspaceId, userId],
    queryFn: () => fetchHomeMaterials(notebookDataClient),
    enabled: Boolean(workspaceId),
  })

  const workspaceQuery = useQuery({
    queryKey: [...workspaceGeneralQueryKey, workspaceId, userId],
    queryFn: () => fetchWorkspaceGeneral(notebookDataClient),
    enabled: Boolean(workspaceId),
  })

  const skippedQuery = useQuery({
    queryKey: ['lab-setup-skipped', workspaceId, userId],
    queryFn: () => fetchLabSetupSkipped(notebookDataClient, workspaceId!),
    enabled: Boolean(workspaceId),
  })

  const timeZone = useDisplayTimeZone(workspaceQuery.data?.timezone)
  const now = appNow()
  const range = homeDayRange(now, timeZone)

  const countsQuery = useQuery({
    queryKey: ['home-counts', workspaceId, userId, range.start, range.end],
    queryFn: () => fetchHomeCounts(notebookDataClient, workspaceId!, range),
    enabled: Boolean(workspaceId) && workspaceQuery.isSuccess,
  })

  const bookingsQuery = useQuery({
    queryKey: ['home-bookings', workspaceId, userId, range.start],
    queryFn: () =>
      fetchCalendarBookings(
        notebookDataClient,
        workspaceId!,
        range.start,
        addDays(new Date(range.start), HOME_PLAN_DAYS).toISOString(),
      ),
    enabled: Boolean(workspaceId) && workspaceQuery.isSuccess,
  })

  const datasetIssuesQuery = useQuery({
    queryKey: ['home-dataset-issues', workspaceId, userId],
    queryFn: () => fetchHomeDatasetIssues(notebookDataClient),
    enabled: Boolean(workspaceId),
  })

  const recentsQuery = useQuery({
    queryKey: ['home-recents', workspaceId, userId],
    queryFn: () => fetchRecentItems(notebookDataClient, userId, 6),
    enabled: Boolean(workspaceId),
  })

  const activityQuery = useQuery({
    queryKey: ['home-activity', workspaceId, userId],

    queryFn: () =>
      fetchAuditEvents(notebookDataClient, { limit: HOME_ACTIVITY_READ }),
    enabled: Boolean(workspaceId),
  })

  const seenQuery = useQuery({
    queryKey: workItemsQueryKeys.seen(),
    queryFn: () => fetchSeenItemKeys(),
    enabled: Boolean(workspaceId),
  })

  const counts = countsQuery.data

  const recents = recentsQuery.data ?? []
  const showFirstRun = recentsQuery.isSuccess && recents.length === 0

  return {
    reviewsQuery,
    materialsQuery,
    workspaceQuery,
    skippedQuery,
    countsQuery,
    bookingsQuery,
    datasetIssuesQuery,
    recentsQuery,
    activityQuery,
    seenQuery,
    counts,
    timeZone,
    now,
    range,
    recents,
    showFirstRun,
    userId,
  }
}

export type HomeBaseReads = ReturnType<typeof useHomeBaseReads>

export function useHomeProjectsReads({
  workspaceId,
  userId,
  showFirstRun,
}: {
  workspaceId: string | undefined
  userId: string
  showFirstRun: boolean
}) {
  const assignmentsQuery = useQuery({
    queryKey: workspaceAccessKeys.assignments(workspaceId ?? '', userId),
    queryFn: () => fetchMyProjectAssignments(notebookDataClient),
    enabled: Boolean(workspaceId) && showFirstRun,
  })

  const projectsQuery = useQuery({
    queryKey: ['home-first-run-projects', workspaceId, userId],
    queryFn: () => fetchProjectSummaries(workspaceId),
    enabled: Boolean(workspaceId) && showFirstRun && assignmentsQuery.isSuccess,
  })

  const projects = homeAssignedProjects(
    projectsQuery.data ?? [],
    assignmentsQuery.data ?? [],
  )

  const projectIds = projects.map((project) => project.id)

  const projectOpensQuery = useQuery({
    queryKey: ['home-first-run-project-opens', workspaceId, userId, projectIds],
    queryFn: () => hasOpenedHomeProject(notebookDataClient, userId, projectIds),
    enabled: showFirstRun && projectsQuery.isSuccess,
  })

  const peopleQuery = useQuery({
    queryKey: ['home-first-run-people', workspaceId, userId, projectIds],
    queryFn: () => fetchHomePeople(notebookDataClient, projectIds, userId),
    enabled: showFirstRun && projectsQuery.isSuccess,
  })

  return {
    assignmentsQuery,
    projectsQuery,
    projects,
    projectIds,
    projectOpensQuery,
    peopleQuery,
  }
}

export type HomeProjectsReads = ReturnType<typeof useHomeProjectsReads>

export function useHomeFirstRunReads({
  workspaceId,
  userId,
  enabled,
  projects,
  projectOpensQuery,
  workspaceName,
  setupDone,
  regulatedLab,
  timeZone,
}: {
  workspaceId: string | undefined
  userId: string
  enabled: boolean
  projects: HomeProjectsReads['projects']
  projectOpensQuery: HomeProjectsReads['projectOpensQuery']
  workspaceName: string
  setupDone: boolean
  regulatedLab: boolean | undefined
  timeZone: string
}) {
  const onboardingQuery = useQuery({
    queryKey: workspaceAccessKeys.onboarding(workspaceId ?? '', userId),
    queryFn: () => fetchMyOnboardingState(notebookDataClient),
    enabled: Boolean(workspaceId) && enabled,
  })

  const onboarding = onboardingQuery.data

  const certificationsQuery = useQuery({
    queryKey: ['home-first-run-certifications', workspaceId, userId],
    queryFn: () =>
      fetchWorkspaceCertifications(
        signatureCertificationDataClient,
        workspaceId!,
      ),
    enabled: Boolean(workspaceId) && enabled,
  })

  const membersQuery = useQuery({
    queryKey: ['home-first-run-members', workspaceId, userId],
    queryFn: () => fetchWorkspaceMemberIdentities(),
    enabled:
      enabled &&
      (onboarding?.workspace_role === 'owner' ||
        onboarding?.workspace_role === 'admin'),
  })

  const experimentsQuery = useQuery({
    queryKey: ['home-first-run-experiments', workspaceId, userId],
    queryFn: () =>
      notebookDataClient.list<{ id: string }>(
        'records',
        `?kind=eq.experiment&created_by_user_id=eq.${encodeURIComponent(userId)}&deleted_at=is.null&select=id&limit=1`,
      ),
    enabled: Boolean(workspaceId) && enabled,
  })

  const mine = (certificationsQuery.data ?? []).find(
    (certification) => certification.userId === userId,
  )

  const setupSteps = firstRunSteps({
    workspaceName,
    accountHint: onboarding?.invitation_accepted_at
      ? t('projects.home.firstRun.acceptedOn', {
          date: homeDueLabel(
            onboarding.invitation_accepted_at,
            appNow(),
            timeZone,
          ),
        })
      : onboarding
        ? t('projects.home.firstRun.joined', { workspace: workspaceName })
        : t('projects.home.firstRun.accountReady'),
    signatureCertified: isCurrentStatement(mine),
    projects,
    hasOpenedProject: projectOpensQuery.data ?? false,
    hasExperiment: (experimentsQuery.data?.length ?? 0) > 0,
    role: onboarding?.workspace_role,
    memberCount: membersQuery.data?.length,
    setupDone,
    regulatedLab,
  })

  return {
    onboardingQuery,
    onboarding,
    certificationsQuery,
    membersQuery,
    experimentsQuery,
    mine,
    setupSteps,
    progress: firstRunProgress(setupSteps),
  }
}

export type HomeFirstRunReads = ReturnType<typeof useHomeFirstRunReads>

/** What the tabs share, and what only the day planner needs once it is open. */
export function useHomePlanReads({
  base,
  workspaceId,
  view,
}: {
  base: HomeBaseReads
  workspaceId: string | undefined
  view: HomeView
}) {
  const { userId, timeZone, now } = base
  const today = homeIsoDay(now, timeZone)

  // Someone with no work yet sees the setup steps instead of the tabs.
  const enabled =
    Boolean(workspaceId) &&
    base.workspaceQuery.isSuccess &&
    base.recentsQuery.isSuccess &&
    !base.showFirstRun

  const experimentsQuery = useQuery({
    queryKey: ['home-experiments', workspaceId, userId],
    queryFn: () => fetchHomeExperiments(notebookDataClient, workspaceId!),
    enabled,
  })

  const milestonesQuery = useQuery({
    queryKey: ['home-milestones', workspaceId, userId, today],
    queryFn: () =>
      fetchHomeMilestones(
        notebookDataClient,
        new Date(timelineWindow(today).start).toISOString(),
      ),
    enabled,
  })

  const projectTitlesQuery = useQuery({
    queryKey: ['home-projects', workspaceId, userId],
    queryFn: () => fetchHomeProjects(notebookDataClient, workspaceId!),
    enabled,
  })

  const planning = enabled && view === 'day'

  const resourcesQuery = useQuery({
    queryKey: ['home-resources', workspaceId],
    queryFn: () => fetchCalendarResources(notebookDataClient, workspaceId!),
    enabled: planning,
  })

  const instrumentsQuery = useQuery({
    queryKey: ['home-instruments', workspaceId],
    queryFn: () => fetchCalendarInstruments(notebookDataClient, workspaceId!),
    enabled: planning,
  })

  const bookingIds = (base.bookingsQuery.data ?? []).map((row) => row.id)

  const myBookingsQuery = useQuery({
    queryKey: ['home-my-bookings', workspaceId, userId, bookingIds],
    queryFn: () => fetchMyBookingIds(notebookDataClient, userId, bookingIds),
    enabled: planning && base.bookingsQuery.isSuccess,
  })

  return {
    experimentsQuery,
    milestonesQuery,
    projectTitlesQuery,
    resourcesQuery,
    instrumentsQuery,
    myBookingsQuery,
  }
}

export type HomePlanReads = ReturnType<typeof useHomePlanReads>

export function useHomeWorkReads({ base }: { base: HomeBaseReads }) {
  const seen = base.seenQuery.data ?? EMPTY_SEEN

  const reviews = (base.reviewsQuery.data ?? []).filter((review) =>
    needsAction(
      {
        kind: 'review_requested',
        state: 'needs_action',
        recordId: review.recordId,
        identifier: review.identifier,
        title: review.title,
      },
      seen,
    ),
  )

  const datasetIssues = base.datasetIssuesQuery.data ?? []

  const materials = (base.materialsQuery.data ?? []).filter((material) =>
    needsAction(material, seen),
  )

  const bookings = (base.bookingsQuery.data ?? []).filter(
    (booking: CalendarBookingWire) => !booking.cancelled_at,
  )

  const activity = (base.activityQuery.data?.events ?? [])
    .filter(
      (event) =>
        event.actorUserId !== base.userId &&
        !BOOKKEEPING_ENTITIES.has(event.entityType) &&
        !isRoutineAuditCheck(event),
    )
    .map(describeAuditEvent)

  const calendarBookings = bookings.map((booking) => toCalendarBooking(booking))

  return {
    reviews,
    datasetIssues,
    materials,
    bookings,
    activity,
    calendarBookings,
  }
}

export type HomeWorkReads = ReturnType<typeof useHomeWorkReads>

export function useHomePlan({
  base,
  plan,
  work,
}: {
  base: HomeBaseReads
  plan: HomePlanReads
  work: HomeWorkReads
}) {
  const members = useWorkspaceMemberNames()
  const { userId, now, timeZone } = base

  const all = {
    reviews: work.reviews,
    datasetIssues: work.datasetIssues,
    materials: work.materials,
    experiments: plan.experimentsQuery.data ?? [],
    milestones: plan.milestonesQuery.data ?? [],
    projects: plan.projectTitlesQuery.data ?? [],
    userId,
    now,
    timeZone,
  }

  const makers = new Map(
    work.bookings.map((booking) => [booking.id, booking.created_by_user_id]),
  )

  const resources = new Map(
    (plan.resourcesQuery.data ?? []).map((resource) => [
      resource.id,
      resource.name,
    ]),
  )

  const taking = new Set(plan.myBookingsQuery.data ?? [])

  return {
    tasks: homeTasks(all),
    lanes: projectLanes(all),
    describeBooking: (booking: CalendarBooking) => {
      const maker = makers.get(booking.id) ?? null

      return {
        mine: maker === userId || taking.has(booking.id),
        resource: resources.get(booking.resourceId) ?? null,
        person: maker ? (members.data?.get(maker) ?? null) : null,
      }
    },
    freeNow: plan.instrumentsQuery.data
      ? freeInstruments(
          plan.instrumentsQuery.data,
          work.calendarBookings,
          now,
          timeZone,
        )
      : [],
  }
}

export function useHomeModel({
  context,
  view,
}: {
  context: CurrentContext
  view: HomeView
}) {
  const workspaceId = context.workspace?.id

  const userId = context.user.id

  const workspaceName =
    context.workspace?.name ?? t('projects.home.firstRun.thisWorkspace')

  const base = useHomeBaseReads({ workspaceId, userId })

  const projects = useHomeProjectsReads({
    workspaceId,
    userId,
    showFirstRun: base.showFirstRun,
  })

  const firstRun = useHomeFirstRunReads({
    workspaceId,
    userId,
    enabled: base.showFirstRun,
    projects: projects.projects,
    projectOpensQuery: projects.projectOpensQuery,
    workspaceName,
    setupDone: Boolean(base.workspaceQuery.data?.setupCompletedAt),
    // A lab with no settings yet is not regulated.
    regulatedLab: base.workspaceQuery.isSuccess
      ? Boolean(base.workspaceQuery.data?.regulatedLab)
      : undefined,
    timeZone: base.timeZone,
  })

  const reads = useHomePlanReads({ base, workspaceId, view })
  const work = useHomeWorkReads({ base })
  const plan = useHomePlan({ base, plan: reads, work })

  const homeQueries = [
    base.workspaceQuery,
    base.countsQuery,
    base.bookingsQuery,
    base.datasetIssuesQuery,
    base.recentsQuery,
    base.reviewsQuery,
    base.materialsQuery,
    base.seenQuery,
    base.activityQuery,
    ...(base.showFirstRun
      ? [
          firstRun.onboardingQuery,
          firstRun.certificationsQuery,
          projects.assignmentsQuery,
          projects.projectsQuery,
          projects.projectOpensQuery,
          projects.peopleQuery,
          firstRun.experimentsQuery,
        ]
      : [
          reads.experimentsQuery,
          reads.milestonesQuery,
          reads.projectTitlesQuery,
        ]),
  ]

  const pageFailed = [base.workspaceQuery, base.recentsQuery].some(
    (query) => query.isError,
  )

  const unavailable = unavailableSections([
    { label: t('projects.home.sections.counts'), queries: [base.countsQuery] },
    {
      label: t('projects.home.sections.today'),
      queries: [base.bookingsQuery],
    },
    {
      label: t('projects.home.sections.needsAttention'),
      queries: [base.datasetIssuesQuery, base.materialsQuery, base.seenQuery],
    },
    {
      label: t('projects.home.sections.awaitingReview'),
      queries: [base.reviewsQuery, base.seenQuery],
    },
    {
      label: t('projects.home.sections.recentActivity'),
      queries: [base.activityQuery],
    },
    ...(base.showFirstRun
      ? [
          {
            label: t('projects.home.sections.getSetUp'),
            queries: [
              firstRun.onboardingQuery,
              firstRun.certificationsQuery,
              projects.assignmentsQuery,
              projects.projectsQuery,
              projects.projectOpensQuery,
              projects.peopleQuery,
              firstRun.experimentsQuery,
            ],
          },
        ]
      : [
          {
            label: t('projects.home.sections.experiments'),
            queries: [reads.experimentsQuery],
          },
          {
            label: t('projects.home.sections.projects'),
            queries: [reads.milestonesQuery, reads.projectTitlesQuery],
          },
        ]),
  ])

  const retryUnavailable = () => {
    for (const section of unavailable)
      for (const query of section.queries)
        if (query.isError) void query.refetch()
  }

  const retryAll = () => {
    for (const query of homeQueries) void query.refetch()
  }

  const today = formatLongDay(appNow(), { timeZone: base.timeZone })

  return {
    context,
    workspaceId,
    workspaceName,

    headerWorkspaceName:
      context.workspace?.name ?? t('projects.home.workspace'),
    ...base,
    homeQueries,
    pageFailed,
    unavailable,
    retryUnavailable,
    retryAll,
    projects: projects.projects,
    projectIds: projects.projectIds,
    onboarding: firstRun.onboarding,
    onboardingQuery: firstRun.onboardingQuery,
    certificationsQuery: firstRun.certificationsQuery,
    peopleQuery: projects.peopleQuery,
    projectsQuery: projects.projectsQuery,
    skippedQuery: base.skippedQuery,
    setupSteps: firstRun.setupSteps,
    progress: firstRun.progress,
    today,
    joinedToday:
      base.showFirstRun &&
      Boolean(firstRun.onboarding) &&
      isSameDayInZone(
        new Date(firstRun.onboarding!.joined_at),
        appNow(),
        base.timeZone,
      ),
    readWork: work,
    plan,
  }
}

export function useLabSetupPrompt({
  workspaceId,
  role,
  forceSetup,
  workspaceQuery,
  skippedQuery,
}: {
  workspaceId: string | undefined
  role: string | undefined
  forceSetup: true | undefined
  workspaceQuery: {
    isSuccess: boolean
    data?: { setupCompletedAt?: string | null } | null
  }
  skippedQuery: { isPending: boolean; data?: boolean }
}) {
  const [setupClosed, setSetupClosed] = useState(false)

  const setupDone = Boolean(workspaceQuery.data?.setupCompletedAt)

  const skippedElsewhere = skippedQuery.data === true

  const open =
    !setupClosed &&
    role === 'owner' &&
    Boolean(workspaceId) &&
    workspaceQuery.isSuccess &&
    !skippedQuery.isPending &&
    !setupDone &&
    (forceSetup === true ||
      !(skippedElsewhere || setupWasSkipped(workspaceId!)))

  const close = () => {
    if (forceSetup !== true && workspaceId) {
      rememberSetupSkipped(workspaceId)

      void skipLabSetup(notebookDataClient, workspaceId).catch(() => undefined)
    }

    setSetupClosed(true)
  }

  return { open, close }
}

export function homeGreeting(
  name: string | null | undefined,
  timeZone: string,
  at: Date = appNow(),
): string {
  const first = name?.trim().split(/\s+/)[0]

  if (!first) return t('projects.home.title')

  const hour = Number(formatTime(at, { timeZone }).split(':')[0])

  return hour >= 5 && hour < 12
    ? t('projects.home.greeting.morning', { name: first })
    : hour >= 12 && hour < 18
      ? t('projects.home.greeting.afternoon', { name: first })
      : t('projects.home.greeting.evening', { name: first })
}
