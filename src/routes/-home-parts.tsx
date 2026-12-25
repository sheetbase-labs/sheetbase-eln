import { Link } from '@tanstack/react-router'

import { Button } from '#/components/ui/button'
import { Notice } from '#/components/ui/alert'
import {
  Inspector,
  InspectorSection,
  PageHeader,
  Section,
} from '#/components/ui/layout'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { Skeleton } from '#/components/ui/skeleton'
import { JoinedWelcome } from '#/components/shell/joined-welcome'
import { ObjectHistoryDialog } from '#/components/audit/object-history-dialog'
import {
  auditLinkFor,
  collapseActivity,
  ENTITY_LABELS,
  isStructuredChangeValue,
} from '#/lib/audit-history'
import type {
  CollapsedActivity,
  DescribedAuditEvent,
} from '#/lib/audit-history'
import { cn } from '#/lib/utils'
import { rich, t } from '#/copy'

import { HOME_ACTIVITY_ROWS } from './-home-model'
import { formatTime } from '#/lib/format-date'
import { Card } from '#/components/ui/card'
import { SectionHeading } from '#/components/ui/section-heading'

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
  tabs,
}: {
  greeting?: string
  today: string
  joinedToday: boolean
  unavailable: { label: string }[]
  onRetryUnavailable: () => void
  tabs?: React.ReactNode
}): React.ReactElement {
  return (
    <>
      <PageHeader
        className={tabs ? 'bg-transparent' : 'border-b-0 bg-transparent'}
        tabs={tabs}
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
        <div className="px-4 py-2 md:px-6">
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

export function HomeActivity({
  activity,
  userId,
  timeZone,
}: {
  activity: DescribedAuditEvent[]
  userId: string
  timeZone: string
}): React.ReactElement | null {
  if (activity.length === 0) return null

  const heading = t('projects.home.sections.recentActivity')

  return (
    <section
      aria-label={heading}
      className="flex flex-col gap-3 px-4 pb-8 pt-2 md:px-6"
    >
      <SectionHeading>{heading}</SectionHeading>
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
    </section>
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
      <div className="px-4 pt-2 md:px-6">
        <LoadingBlock label={t('projects.home.loading')} rows={8} />
      </div>
    </div>
  )
}
