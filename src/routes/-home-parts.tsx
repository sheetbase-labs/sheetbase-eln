import { useMemo } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useOpenRow } from '#/components/workspace/workspace-navigation'

import { Button } from '#/components/ui/button'
import { Row, RowList } from '#/components/ui/row'
import { Notice } from '#/components/ui/alert'
import { Icon } from '#/components/icons'
import {
  Inspector,
  InspectorSection,
  PageHeader,
  Section,
} from '#/components/ui/layout'
import { TableBox } from '#/components/ui/table'
import { RegistryGrid } from '#/components/inventory/registry-grid'
import { EmptyState } from '#/components/ui/empty-state'
import { LoadingBlock, SectionSkeleton } from '#/components/ui/page-skeleton'
import { Skeleton } from '#/components/ui/skeleton'
import { JoinedWelcome } from '#/components/shell/joined-welcome'
import { ObjectHistoryDialog } from '#/components/audit/object-history-dialog'
import {
  auditLinkFor,
  collapseActivity,
  ENTITY_LABELS,
  isStructuredChangeValue,
} from '#/lib/audit-history'
import { homeMaterialExpiryLabel } from '#/lib/home-data'
import type {
  CollapsedActivity,
  DescribedAuditEvent,
} from '#/lib/audit-history'
import { datasetPath, datasetValuePath, reagentPath } from '#/lib/navigation'
import { cn } from '#/lib/utils'
import { now as appNow } from '#/lib/clock'
import { rich, t } from '#/copy'

import { HOME_ACTIVITY_ROWS } from './-home-model'
import { homeRecentColumns, homeReviewColumns } from './-home-columns'
import type { HomeReviewRow } from './-home-columns'
import type { WorkItem } from '#/lib/work-items/data'
import type { RecentItem } from '#/lib/recents'
import { TodayBookingsList } from '#/components/home/today-bookings-list'
import type { TodayBooking } from '#/components/home/today-bookings-list'
import { formatTime } from '#/lib/format-date'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

function datasetIssuePath(issue: {
  id: string
  rowId: string | null
  fieldId: string | null
}): string {
  return issue.rowId && issue.fieldId
    ? datasetValuePath(issue.id, issue.rowId, issue.fieldId)
    : datasetPath(issue.id)
}

export type AttentionMaterial = Pick<
  WorkItem,
  'recordId' | 'identifier' | 'title' | 'dueAt' | 'reason'
>

export function SectionUnavailable({
  what,
  onRetry,
}: {
  what: string
  onRetry: () => void
}): React.ReactElement {
  return (
    <div className="flex items-center gap-2 text-label text-fg-muted">
      <span>{t('projects.home.unavailable.section', { what })}</span>
      <Button size="sm" variant="quiet" onClick={onRetry}>
        {t('common.actions.tryAgain')}
      </Button>
    </div>
  )
}

export function ActivitySubject({
  described,
}: {
  described: DescribedAuditEvent
}): React.ReactElement {
  const link = auditLinkFor(described.event)

  if (link)
    return (
      <a href={link.href} className="hover:text-link">
        {described.sentenceSubject}
      </a>
    )

  return (
    <ObjectHistoryDialog
      objectId={described.event.entityUuid}
      objectLabel={
        ENTITY_LABELS[described.event.entityType] ?? described.event.entityType
      }
      inline={{
        text: described.sentenceSubject,
        label: t('projects.home.activity.subjectHistory', {
          subject: described.sentenceSubject,
        }),
      }}
    />
  )
}

export function HomeHeader({
  greeting,
  today,
  joinedToday,
  unavailable,
  onRetryUnavailable,
}: {
  greeting?: string
  today: string
  joinedToday: boolean
  unavailable: { label: string }[]
  onRetryUnavailable: () => void
}): React.ReactElement {
  return (
    <>
      <PageHeader
        className="border-b-0 bg-transparent"
        title={greeting ?? t('projects.home.title')}
        paneTitle={t('projects.home.title')}
        meta={
          <span>
            {today}
            {joinedToday ? t('projects.home.joinedToday') : ''}
          </span>
        }
      />
      {unavailable.length ? (
        <div className="px-4 pb-2 md:px-6">
          <Notice
            tone="warn"
            title={t('projects.home.unavailable.partTitle')}
            action={
              <Button size="sm" onClick={onRetryUnavailable}>
                {t('common.actions.tryAgain')}
              </Button>
            }
          >
            {t('projects.home.unavailable.partBody', {
              sections: unavailable.map((section) => section.label).join(', '),
            })}
          </Notice>
        </div>
      ) : null}
    </>
  )
}

export function HomeBookingsSection({
  bookings,
  timeZone,
  loading,
  failed,
  onRetry,
}: {
  bookings: TodayBooking[]
  timeZone: string
  loading: boolean
  failed: boolean
  onRetry: () => void
}): React.ReactElement {
  return (
    <div className="md:hidden">
      <Section
        title={t('projects.home.sections.today')}
        action={
          <Link to="/schedule" className="text-label">
            {t('projects.home.fullSchedule')}
          </Link>
        }
      >
        {failed ? (
          <SectionUnavailable
            what={t('projects.home.sections.today')}
            onRetry={onRetry}
          />
        ) : bookings.length ? (
          <TodayBookingsList bookings={bookings} timeZone={timeZone} />
        ) : loading ? (
          <LoadingBlock label={t('projects.home.loading')} rows={2} />
        ) : (
          <p className="m-0 text-label text-fg-muted">
            {t('projects.home.noBookings')}
          </p>
        )}
      </Section>
    </div>
  )
}

export function HomeRecentsSection({
  recents,
}: {
  recents: RecentItem[]
}): React.ReactElement {
  const navigate = useNavigate()

  const openRecent = useOpenRow<RecentItem>(
    navigate,
    (r) => r.destination,
    (r) => r.label,
  )

  const recentColumns = useMemo(
    () => homeRecentColumns(openRecent),
    [openRecent],
  )

  return (
    <Section title={t('projects.home.sections.continueWorking')}>
      {recents.length ? (
        <TableBox>
          <RegistryGrid
            label={t('projects.home.sections.continueWorking')}
            rows={recents}
            columns={recentColumns}
            getRowId={(recent) => `${recent.kind}:${recent.id}`}
            selectable={false}
            onRowClick={openRecent}
          />
        </TableBox>
      ) : (
        <EmptyState
          className="py-2"
          title={t('projects.home.noRecents')}
          description={t('projects.home.noRecentsBody')}
        />
      )}
    </Section>
  )
}

export function HomeReviewsSection({
  reviews,
  count,
  failed,
  onRetry,
  timeZone,
}: {
  reviews: HomeReviewRow[]
  count: number | undefined
  failed: boolean
  onRetry: () => void
  timeZone: string
}): React.ReactElement {
  const navigate = useNavigate()

  const openReview = useOpenRow<HomeReviewRow>(
    navigate,
    (r) => `/review/${encodeURIComponent(r.revisionId)}`,
    (r) => r.title,
  )

  const reviewColumns = useMemo(
    () => homeReviewColumns(timeZone, openReview),
    [timeZone, openReview],
  )

  return (
    <Section
      title={t('projects.home.sections.awaitingReview')}
      action={
        count != null && reviews.length < count ? (
          <Link to="/inbox" search={{ type: 'reviews' }} className="text-label">
            {t('projects.home.allReviews', { count })}
          </Link>
        ) : undefined
      }
    >
      {failed ? (
        <SectionUnavailable
          what={t('projects.home.what.reviews')}
          onRetry={onRetry}
        />
      ) : reviews.length ? (
        <>
          <TableBox className="max-md:hidden">
            <RegistryGrid
              label={t('projects.home.sections.awaitingReview')}
              rows={reviews}
              columns={reviewColumns}
              getRowId={(review) => review.id}
              selectable={false}
              onRowClick={openReview}
            />
          </TableBox>
          {/* A phone gets the record and the way into its review. */}
          <ul
            aria-label={t('projects.home.sections.awaitingReview')}
            className="m-0 flex list-none flex-col p-0 md:hidden"
          >
            {reviews.map((review) => (
              <li key={review.id}>
                <Row
                  to={`/review/${encodeURIComponent(review.revisionId)}`}
                  title={review.title}
                  meta={`${review.identifier}${review.projectTitle ? ` · ${review.projectTitle}` : ''}`}
                />
              </li>
            ))}
          </ul>
        </>
      ) : (
        <EmptyState
          className="py-2"
          title={t('projects.home.noReviews')}
          description={t('projects.home.noReviewsBody')}
        />
      )}
    </Section>
  )
}

export function HomeBusySections({
  todayBookings,
  timeZone,
  bookingsLoading,
  bookingsFailed,
  onRetryBookings,
  reviewCount,
  reviewsSettledEmpty,
  reviews,
  reviewsFailed,
  onRetryReviews,
  recents,
}: {
  todayBookings: TodayBooking[]
  timeZone: string
  bookingsLoading: boolean
  bookingsFailed: boolean
  onRetryBookings: () => void
  reviewCount: number | undefined
  reviewsSettledEmpty: boolean
  reviews: HomeReviewRow[]
  reviewsFailed: boolean
  onRetryReviews: () => void
  recents: RecentItem[]
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-7 px-4 pb-8 pt-2 md:px-6">
      {/* MOB-01.2: on a phone the inspector is a sheet behind a tap, so
                today's bookings are page content — the first thing a bench user
                needs is what they are doing next. */}
      <HomeBookingsSection
        bookings={todayBookings}
        timeZone={timeZone}
        loading={bookingsLoading}
        failed={bookingsFailed}
        onRetry={onRetryBookings}
      />

      {reviewsSettledEmpty ? (
        <>
          <HomeRecentsSection recents={recents} />
          {/* Nothing to review is one line, not a section: the work
                    the person can pick up comes first. */}
          <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-label text-fg-muted">
            <Icon name="check" size={14} className="text-success-text" />
            <span>{t('projects.home.noReviews')}</span>
          </p>
        </>
      ) : (
        <>
          <HomeReviewsSection
            reviews={reviews}
            count={reviewCount}
            failed={reviewsFailed}
            onRetry={onRetryReviews}
            timeZone={timeZone}
          />
          <HomeRecentsSection recents={recents} />
        </>
      )}
    </div>
  )
}

export function HomeFirstRunSections({
  workspaceId,
  workspaceName,
  userId,
  email,
  role,
  setupSteps,
  progress,
}: {
  workspaceId: string | undefined
  workspaceName: string
  userId: string
  email: string
  role: string | undefined
  setupSteps: {
    label: string
    hint: string
    done: boolean
    actionLabel?: string
    actionTo?: string
  }[]
  progress: { done: number; total: number }
}): React.ReactElement {
  return (
    <div className="flex flex-col gap-6 px-4 pb-8 pt-2 md:px-6">
      {workspaceId ? (
        <JoinedWelcome
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          userId={userId}
          email={email}
          role={role}
        />
      ) : null}
      <section className="flex flex-col gap-2">
        <div className="flex items-baseline gap-2">
          <SectionHeading
            count={t('projects.home.firstRun.progress', {
              done: progress.done,
              total: progress.total,
            })}
          >
            {t('projects.home.firstRun.getSetUp')}
          </SectionHeading>
        </div>
        <ul className="m-0 flex list-none flex-col p-0">
          {setupSteps.map((step, index) => (
            <li
              key={step.label}
              className="grid grid-cols-[24px_minmax(0,1fr)_auto] items-center gap-3 border-b border-border-subtle py-3 last:border-0"
            >
              <span
                className={cn(
                  'flex size-[22px] items-center justify-center rounded-full border text-caption font-semibold',
                  step.done
                    ? 'border-success bg-success-wash text-success-text'
                    : 'border-border-strong text-fg-muted',
                )}
              >
                {step.done ? '✓' : index + 1}
              </span>
              <div className="min-w-0">
                <div className="font-medium">{step.label}</div>
                <div className="text-label text-fg-muted">{step.hint}</div>
              </div>
              {!step.done && step.actionTo ? (
                <Button
                  size="sm"
                  variant={index === 1 ? 'primary' : undefined}
                  nativeButton={false}
                  render={<Link to={step.actionTo} />}
                >
                  {step.actionLabel}
                </Button>
              ) : (
                <span />
              )}
            </li>
          ))}
        </ul>
      </section>

      <Section title={t('projects.home.sections.continueWorking')}>
        <Card
          tone="plain"
          padding="lg"
          className="border-dashed border-border-strong py-5 text-label text-fg-muted"
        >
          {t('projects.home.firstRun.continueEmpty')}
        </Card>
      </Section>
    </div>
  )
}

export function ActivityRow({
  described,
  userId,
  timeZone,
}: {
  described: CollapsedActivity
  userId: string
  timeZone: string
}): React.ReactElement {
  return (
    <li className="flex gap-3">
      <span className="num w-10 shrink-0 text-label text-fg-muted">
        {formatTime(described.event.createdAt, { timeZone })}
      </span>
      <div className="min-w-0 text-label">
        <div>
          <b className="font-medium">
            {described.event.actorUserId === userId
              ? t('projects.home.activity.you')
              : (described.event.actorName ??
                t('projects.home.activity.system'))}
          </b>{' '}
          {described.action} <ActivitySubject described={described} />
          {described.others > 0
            ? t('projects.home.activity.andMore', {
                count: described.others,
              })
            : described.count > 1
              ? t('projects.home.activity.times', {
                  count: described.count,
                })
              : ''}
        </div>
        {(described.count > 1 ? [] : described.changes).map((change) => (
          <div key={`${change.label}:${change.kind}`} className="text-fg-muted">
            {isStructuredChangeValue(change.from) ||
            isStructuredChangeValue(change.to)
              ? t('projects.home.activity.edited')
              : t('projects.home.activity.change', {
                  label: change.label,
                  value:
                    change.kind === 'changed'
                      ? t('projects.home.activity.changed', {
                          from: change.from ?? '—',
                          to: change.to ?? '—',
                        })
                      : (change.to ?? change.from ?? change.kind),
                })}
          </div>
        ))}
      </div>
    </li>
  )
}

function TodaySection({
  bookings,
  timeZone,
  loading,
  failed,
  onRetry,
}: {
  bookings: TodayBooking[]
  timeZone: string
  loading: boolean
  failed: boolean
  onRetry: () => void
}): React.ReactElement {
  return (
    <InspectorSection
      title={t('projects.home.sections.today')}
      action={<Link to="/schedule">{t('projects.home.fullSchedule')}</Link>}
    >
      {failed ? (
        <SectionUnavailable
          what={t('projects.home.what.todaysBookings')}
          onRetry={onRetry}
        />
      ) : bookings.length ? (
        <TodayBookingsList bookings={bookings} timeZone={timeZone} />
      ) : loading ? (
        <LoadingBlock label={t('projects.home.loading')} rows={2} />
      ) : (
        <p className="m-0 text-label text-fg-muted">
          {t('projects.home.noBookings')}
        </p>
      )}
    </InspectorSection>
  )
}

function AttentionSection({
  datasetIssues,
  materials,
  timeZone,
  loading,
  failed,
  onRetry,
}: {
  datasetIssues: {
    id: string
    identifier: string
    rowId: string | null
    fieldId: string | null
    label: string
    detail: string
  }[]
  materials: AttentionMaterial[]
  timeZone: string
  loading: boolean
  failed: boolean
  onRetry: () => void
}): React.ReactElement {
  return (
    <InspectorSection title={t('projects.home.sections.needsAttention')}>
      {failed ? (
        <SectionUnavailable
          what={t('projects.home.what.needsAttention')}
          onRetry={onRetry}
        />
      ) : datasetIssues.length || materials.length ? (
        <RowList>
          {datasetIssues.map((f) => (
            <Row
              key={f.id}
              to={datasetIssuePath(f)}
              leading={
                <span className="text-danger">
                  <Icon name="warn" size={14} />
                </span>
              }
              title={`${f.identifier} · ${f.label}`}
              meta={f.detail}
              detail={f.detail}
            />
          ))}
          {materials.map((material) => (
            <Row
              key={material.recordId ?? material.identifier}
              to={
                material.recordId
                  ? reagentPath(material.recordId)
                  : '/materials'
              }
              leading={
                <span className="text-warning-text">
                  <Icon name="warn" size={14} />
                </span>
              }
              title={`${material.identifier ?? material.title} · ${homeMaterialExpiryLabel(material, appNow(), timeZone)}`}
              meta={material.title}
            />
          ))}
        </RowList>
      ) : loading ? (
        <LoadingBlock label={t('projects.home.loading')} rows={2} />
      ) : (
        <p className="m-0 text-label text-fg-muted">
          {t('projects.home.nothingNeedsAttention')}
        </p>
      )}
    </InspectorSection>
  )
}

function ActivitySection({
  activity,
  userId,
  timeZone,
  loading,
  failed,
  onRetry,
}: {
  activity: DescribedAuditEvent[]
  userId: string
  timeZone: string
  loading: boolean
  failed: boolean
  onRetry: () => void
}): React.ReactElement {
  return (
    <InspectorSection title={t('projects.home.sections.recentActivity')}>
      {failed ? (
        <SectionUnavailable
          what={t('projects.home.sections.recentActivity')}
          onRetry={onRetry}
        />
      ) : activity.length ? (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {collapseActivity(activity)
            .slice(0, HOME_ACTIVITY_ROWS)
            .map((described) => (
              <ActivityRow
                key={described.event.id}
                described={described}
                userId={userId}
                timeZone={timeZone}
              />
            ))}
        </ul>
      ) : loading ? (
        <LoadingBlock label={t('projects.home.loading')} rows={3} />
      ) : (
        <p className="m-0 text-label text-fg-muted">
          {t('projects.home.activity.none')}
        </p>
      )}
    </InspectorSection>
  )
}

export function HomeInspectorToday({
  todayBookings,
  timeZone,
  bookingsLoading,
  bookingsFailed,
  onRetryBookings,
  datasetIssues,
  materials,
  attentionLoading,
  attentionFailed,
  onRetryAttention,
  activity,
  activityLoading,
  activityFailed,
  onRetryActivity,
  userId,
}: {
  todayBookings: TodayBooking[]
  timeZone: string
  bookingsLoading: boolean
  bookingsFailed: boolean
  onRetryBookings: () => void
  datasetIssues: {
    id: string
    identifier: string
    rowId: string | null
    fieldId: string | null
    label: string
    detail: string
  }[]
  materials: AttentionMaterial[]
  attentionLoading: boolean
  attentionFailed: boolean
  onRetryAttention: () => void
  activity: DescribedAuditEvent[]
  activityLoading: boolean
  activityFailed: boolean
  onRetryActivity: () => void
  userId: string
}): React.ReactElement {
  // A section that settled with nothing in it costs a heading and a gap to say
  // so. Those fold into one muted line under the sections that have content.
  const attentionEmpty =
    !attentionLoading &&
    !attentionFailed &&
    datasetIssues.length === 0 &&
    materials.length === 0

  const activityEmpty =
    !activityLoading && !activityFailed && activity.length === 0

  return (
    <Inspector label={t('projects.home.sections.today')}>
      <TodaySection
        bookings={todayBookings}
        timeZone={timeZone}
        loading={bookingsLoading}
        failed={bookingsFailed}
        onRetry={onRetryBookings}
      />
      {attentionEmpty ? null : (
        <AttentionSection
          datasetIssues={datasetIssues}
          materials={materials}
          timeZone={timeZone}
          loading={attentionLoading}
          failed={attentionFailed}
          onRetry={onRetryAttention}
        />
      )}
      {activityEmpty ? null : (
        <ActivitySection
          activity={activity}
          userId={userId}
          timeZone={timeZone}
          loading={activityLoading}
          failed={activityFailed}
          onRetry={onRetryActivity}
        />
      )}
      {attentionEmpty || activityEmpty ? (
        <p className="m-0 text-label text-fg-muted">
          {[
            attentionEmpty ? t('projects.home.nothingNeedsAttention') : null,
            activityEmpty ? t('projects.home.activity.none') : null,
          ]
            .filter(Boolean)
            .join(' ')}
        </p>
      ) : null}
    </Inspector>
  )
}

export function HomeInspectorFirstRun({
  projects,
  role,
  people,
}: {
  projects: { id: string; title: string; accessLevel: string }[]
  role: string | undefined
  people: { id: string; name: string; role: string }[]
}): React.ReactElement {
  return (
    <Inspector label={t('projects.home.sections.getSetUp')}>
      <InspectorSection title={t('projects.home.sections.yourProjects')}>
        {projects.length ? (
          <ul className="m-0 flex list-none flex-col p-0">
            {projects.map((project) => (
              <li
                key={project.id}
                className="flex items-baseline gap-3 border-b border-border-subtle py-2 last:border-0"
              >
                <Link
                  to="/projects/$projectId"
                  params={{ projectId: project.id }}
                  className="min-w-0 flex-1 truncate"
                >
                  {project.title}
                </Link>
                <span className="text-label capitalize text-fg-muted">
                  {project.accessLevel}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-label text-fg-muted">
            {role === 'owner' || role === 'admin'
              ? rich('projects.home.noProjectsYet', {
                  link: (text) => (
                    <Link to="/projects" search={{ new: true }}>
                      {text}
                    </Link>
                  ),
                })
              : t('projects.home.projectsAfterAdded')}
          </p>
        )}
      </InspectorSection>
      <InspectorSection title={t('projects.home.peopleToKnow')}>
        {people.length ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {people.map((person) => (
              <li key={person.id} className="flex items-baseline gap-3">
                <span className="flex-1">{person.name}</span>
                <span className="text-label capitalize text-fg-muted">
                  {person.role}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-label text-fg-muted">
            {t('projects.home.peopleEmpty')}
          </p>
        )}
      </InspectorSection>
      <InspectorSection title={t('projects.home.help')}>
        <ul className="m-0 flex list-none flex-col gap-2 p-0 text-label">
          <li>
            <Link to="/help/records">{t('projects.home.helpRecords')}</Link>
          </li>
          <li>
            <Link to="/help/shortcuts">{t('projects.home.helpShortcuts')}</Link>
          </li>
        </ul>
      </InspectorSection>
    </Inspector>
  )
}

export function HomeUnavailable({
  onRetry,
}: {
  onRetry: () => void
}): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PageHeader title={t('projects.home.unavailable.pageTitle')} />
      <div className="p-4 md:px-6">
        <Notice
          tone="bad"
          action={
            <Button onClick={onRetry}>{t('common.actions.tryAgain')}</Button>
          }
        >
          {t('projects.home.unavailable.pageBody')}
        </Notice>
      </div>
    </div>
  )
}

export function HomeLoading(): React.ReactElement {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto">
      <PageHeader
        className="border-b-0 bg-transparent"
        title={t('projects.home.title')}
        meta={<Skeleton className="h-3 w-56" />}
      />
      <div role="status" className="flex flex-col gap-7 px-4 pb-8 pt-2 md:px-6">
        <span className="sr-only">{t('projects.home.loading')}</span>
        <SectionSkeleton
          title={t('projects.home.sections.awaitingReview')}
          columns={4}
          rows={5}
        />
        <SectionSkeleton
          title={t('projects.home.sections.continueWorking')}
          columns={4}
          rows={6}
        />
      </div>
    </div>
  )
}
