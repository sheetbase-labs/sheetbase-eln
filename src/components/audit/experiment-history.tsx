import { Select } from '#/components/ui/select'
import { Person } from '#/components/ui/person'
import { LoadingBlock } from '#/components/ui/page-skeleton'
import { useState } from 'react'
import { z } from 'zod'
import { clockOption } from '#/lib/display-clock'
import { useQuery } from '@tanstack/react-query'

import { useDisplayTimeZone } from '#/lib/display-time-zone'
import { Button, buttonVariants } from '#/components/ui/button'
import { IconButton } from '#/components/ui/icon-button'
import {
  RegistryGrid,
  bandRow,
  useRowFocus,
} from '#/components/inventory/registry-grid'
import type {
  RegistryColumn,
  RegistryRow,
} from '#/components/inventory/registry-grid'
import {
  auditEventMatchesCategory,
  auditHistoryCategories,
  auditKnockOnEvents,
  auditLinkFor,
  describeAuditEvent,
  fetchRecordAuditHistory,
  groupAuditEventsByDay,
  readableChangeValue,
} from '#/lib/audit-history'
import type { AuditEventWire, AuditHistoryCategory } from '#/lib/audit-history'
import { notebookDataClient } from '#/lib/notebook-data'
import { Tabs } from '#/components/ui/tabs'
import { SavedTrails } from './saved-trails'
import {
  fetchWorkspaceGeneral,
  workspaceGeneralQueryKey,
} from '#/lib/workspace-general'
import { t } from '#/copy'
import { dateTimeFormat } from '#/lib/intl-cache'
import { Field } from '#/components/ui/input'
import { SectionHeading } from '#/components/ui/section-heading'
import { DescriptionList } from '#/components/ui/layout'
import { Toolbar } from '#/components/ui/toolbar'
import { Notice } from '#/components/ui/alert'

function actor(event: AuditEventWire) {
  return (
    event.actorName ??
    event.actorUserId ??
    (event.actorCredentialId
      ? t('projects.experimentHistory.apiCredential')
      : t('projects.experimentHistory.system'))
  )
}

const capturedText = z.string()

function captured(event: AuditEventWire, key: string) {
  const value = capturedText.safeParse(event.payload[key])

  return value.success
    ? value.data
    : t('projects.experimentHistory.notCaptured')
}

export function ExperimentHistory({
  recordId,
  identifier,
}: {
  recordId: string
  identifier: string
}) {
  const history = useQuery({
    queryKey: ['record-audit-history', recordId],
    queryFn: () => fetchRecordAuditHistory(notebookDataClient, recordId),
  })

  const workspace = useQuery({
    queryKey: workspaceGeneralQueryKey,
    queryFn: () => fetchWorkspaceGeneral(),
  })

  const displayZone = useDisplayTimeZone(workspace.data?.timezone)

  if (history.isPending || workspace.isPending)
    return (
      <LoadingBlock
        label={t('projects.experimentHistory.loading')}
        rows={6}
        className="p-6"
      />
    )

  if (history.error || workspace.error || !workspace.data)
    return (
      <div className="p-6">
        <Notice
          tone="bad"
          action={
            <Button
              onClick={() => {
                void history.refetch()
                void workspace.refetch()
              }}
            >
              {t('common.actions.tryAgain')}
            </Button>
          }
        >
          {t('projects.experimentHistory.loadFailed')}
        </Notice>
      </div>
    )

  return (
    <ExperimentHistoryView
      key={recordId}
      recordId={recordId}
      identifier={identifier}
      events={history.data.events}
      snapshotBefore={history.data.snapshotBefore}
      timeZone={displayZone}
      extra={<SavedTrails recordId={recordId} />}
    />
  )
}

export function ExperimentHistoryView({
  recordId,
  identifier,
  events,
  snapshotBefore,
  timeZone,
  extra,
}: {
  recordId: string
  identifier: string
  events: AuditEventWire[]
  snapshotBefore: number
  timeZone: string

  extra?: React.ReactNode
}) {
  const [category, setCategory] = useState<AuditHistoryCategory>('all')
  const [actorId, setActorId] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const actors = new Map(
    events
      .filter((event) => event.actorUserId)
      .map((event) => [event.actorUserId, actor(event)]),
  )

  const byActor = events.filter(
    (event) => !actorId || event.actorUserId === actorId,
  )

  const visible = byActor.filter((event) =>
    auditEventMatchesCategory(event, category),
  )

  const selected = visible.find((event) => event.id === selectedId)

  const time = dateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    ...clockOption(),
  })

  const rows: RegistryRow<AuditEventWire>[] = groupAuditEventsByDay(
    visible,
    timeZone,
  ).flatMap((day) => [bandRow(day.label), ...day.events])

  const focus = useRowFocus(selectedId, setSelectedId)

  const noReason = t('projects.experimentHistory.notCaptured')

  const columns: RegistryColumn<AuditEventWire>[] = [
    {
      id: 'time',
      header: t('projects.experimentHistory.fields.time'),
      accessorFn: (event) => event.createdAt,
      cell: ({ row }) => (
        <time dateTime={row.original.createdAt}>
          {time.format(new Date(row.original.createdAt))}
        </time>
      ),
    },
    {
      id: 'actor',
      header: t('projects.experimentHistory.fields.actor'),
      accessorFn: (event) => actor(event),
      cell: ({ row }) =>
        row.original.actorUserId && !row.original.actorCredentialId ? (
          <Person
            userId={row.original.actorUserId}
            name={actor(row.original)}
          />
        ) : (
          actor(row.original)
        ),
    },
    {
      id: 'action',
      header: t('projects.experimentHistory.fields.action'),
      accessorFn: (event) => describeAuditEvent(event).action,
      cell: ({ row }) => {
        const described = describeAuditEvent(row.original)

        return (
          <button
            type="button"
            className="text-left focus-visible:outline-2 focus-visible:outline-focus"
            aria-label={t('projects.experimentHistory.inspect', {
              sequence: row.original.sequence,
              action: described.action,
              subject: described.subject,
            })}
            onClick={() => setSelectedId(row.original.id)}
          >
            {described.action}
          </button>
        )
      },
    },
    {
      id: 'object',
      header: t('projects.experimentHistory.fields.object'),
      accessorFn: (event) => describeAuditEvent(event).readableSubject,
      cell: ({ row }) => describeAuditEvent(row.original).readableSubject,
    },
    {
      id: 'field',
      header: t('projects.experimentHistory.fields.field'),
      accessorFn: (event) =>
        describeAuditEvent(event)
          .changes.map((change) => change.label)
          .join(', '),
      cell: ({ row }) =>
        describeAuditEvent(row.original)
          .changes.map((change) => change.label)
          .join(', ') || '—',
    },
    {
      id: 'change',
      header: t('projects.experimentHistory.fields.change'),
      enableSorting: false,
      cell: ({ row }) => {
        const described = describeAuditEvent(row.original)

        return described.changes.length
          ? described.changes.map((change, index) => (
              <span key={change.label}>
                {index > 0 ? ', ' : null}
                <span className="text-fg-muted line-through">
                  {readableChangeValue(change.from)}
                </span>{' '}
                → {readableChangeValue(change.to)}
              </span>
            ))
          : described.event.operation === 'update'
            ? noReason
            : '—'
      },
    },
    {
      id: 'reason',
      header: t('projects.experimentHistory.fields.reason'),
      accessorFn: (event) => captured(event, 'reason'),
      cell: ({ row }) => {
        const reason = captured(row.original, 'reason')

        return reason === noReason ? (
          '—'
        ) : (
          <span className="block max-w-80 truncate" title={reason}>
            {reason}
          </span>
        )
      },
    },
  ]

  const exportQuery = new URLSearchParams({
    category,
    before: String(snapshotBefore),
  })

  if (actorId) exportQuery.set('actor', actorId)

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      data-history-ready="true"
    >
      <Toolbar className="border-border max-md:flex-wrap">
        <Tabs
          mode="state"
          variant="segment"
          label={t('projects.experimentHistory.category')}
          value={category}
          onValueChange={(next) => {
            const chosen = auditHistoryCategories.find((kind) => kind === next)

            if (chosen) setCategory(chosen)

            setSelectedId(null)
          }}
          items={auditHistoryCategories.map((kind) => ({
            key: kind,
            label: (
              <span className="capitalize">
                {t(`projects.experimentHistory.categories.${kind}`)}
              </span>
            ),
            count: byActor.filter((event) =>
              auditEventMatchesCategory(event, kind),
            ).length,
          }))}
        />
        <Field
          label={t('projects.experimentHistory.actorColon')}
          className="ml-auto flex-row items-center"
        >
          <Select
            aria-label={t('projects.experimentHistory.actorFilter')}
            value={actorId}
            onChange={(event) => {
              setActorId(event.target.value)
              setSelectedId(null)
            }}
          >
            <option value="">
              {t('projects.experimentHistory.anyone', {
                count: events.length,
              })}
            </option>
            {Array.from(
              actors,
              ([id, name]) =>
                id && (
                  <option key={id} value={id}>
                    {name} (
                    {events.filter((event) => event.actorUserId === id).length})
                  </option>
                ),
            )}
          </Select>
        </Field>
        <a
          className={buttonVariants({ size: 'sm' })}
          href={`/api/export/record/${recordId}/audit?${exportQuery}`}
        >
          {t('projects.experimentHistory.export')}
        </a>
      </Toolbar>
      {extra}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto lg:flex-row lg:overflow-hidden">
        <div className="min-w-0 shrink-0 overflow-auto lg:flex-1">
          <RegistryGrid
            label={t('projects.experimentHistory.tableLabel', {
              identifier,
            })}
            rows={rows}
            columns={columns}
            getRowId={(event) => event.id}
            {...focus}
            onRowClick={(event) => setSelectedId(event.id)}
            exportName={t('projects.experimentHistory.tableLabel', {
              identifier,
            })}
          />
          {!visible.length && (
            <p className="px-6 py-3 text-fg-muted">
              {t('projects.experimentHistory.emptySelection', {
                what:
                  category === 'all'
                    ? t('projects.experimentHistory.auditEntries')
                    : t(`projects.experimentHistory.categories.${category}`),
              })}
            </p>
          )}
        </div>
        {selected && (
          <EntryDetails
            event={selected}
            events={events}
            timeZone={timeZone}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
      <div className="flex justify-between border-t border-border px-4 md:px-6 py-2 text-label text-fg-muted">
        <span>
          {t('projects.experimentHistory.entries', {
            shown: visible.length,
            total: events.length,
          })}
        </span>
        <span>
          {t('projects.experimentHistory.timesIn', { zone: timeZone })}
        </span>
      </div>
    </div>
  )
}

function EntryDetails({
  event,
  events,
  timeZone,
  onClose,
}: {
  event: AuditEventWire
  events: AuditEventWire[]
  timeZone: string
  onClose: () => void
}) {
  const described = describeAuditEvent(event)
  const effects = auditKnockOnEvents(event, events)
  const link = auditLinkFor(event)

  return (
    <aside
      aria-label={t('projects.experimentHistory.details.label')}
      className="w-full min-w-0 shrink-0 space-y-[18px] overflow-y-auto border-t border-border p-4 text-body lg:w-[300px] lg:border-l lg:border-t-0"
    >
      <SectionHeading
        as="h3"
        level="group"
        action={
          <IconButton
            icon="x"
            label={t('projects.experimentHistory.details.close')}
            onClick={onClose}
          />
        }
      >
        {t('projects.experimentHistory.details.entry')}
      </SectionHeading>
      <DescriptionList
        labelWidth={72}
        className="gap-x-2 gap-y-1.5 text-body [overflow-wrap:anywhere]"
        items={[
          [
            t('projects.experimentHistory.details.when'),
            dateTimeFormat('en-GB', {
              timeZone,
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
              timeZoneName: 'short',
              ...clockOption(),
            }).format(new Date(event.createdAt)),
          ],
          [t('projects.experimentHistory.fields.actor'), actor(event)],
          [t('projects.experimentHistory.fields.action'), described.action],
          [
            t('projects.experimentHistory.fields.object'),
            link ? (
              <a className="text-primary-text" href={link.href}>
                {described.subject}
              </a>
            ) : (
              described.subject
            ),
          ],
          ...described.changes.flatMap(
            (change): [React.ReactNode, React.ReactNode][] => [
              [t('projects.experimentHistory.fields.field'), change.label],
              [
                t('projects.experimentHistory.details.oldValue'),
                <span className="whitespace-pre-wrap">
                  {change.from ?? '—'}
                </span>,
              ],
              [
                t('projects.experimentHistory.details.newValue'),
                <span className="whitespace-pre-wrap">{change.to ?? '—'}</span>,
              ],
            ],
          ),
          ...(described.changes.length
            ? []
            : [
                [
                  t('projects.experimentHistory.details.values'),
                  t('projects.experimentHistory.notCaptured'),
                ] satisfies [React.ReactNode, React.ReactNode],
              ]),
          [
            t('projects.experimentHistory.fields.reason'),
            captured(event, 'reason'),
          ],
          [
            t('projects.experimentHistory.details.session'),
            <span className="mono text-label">
              {captured(event, 'sessionId')}
            </span>,
          ],
          [
            t('projects.experimentHistory.details.client'),
            <span className="mono text-label">
              {event.clientId ?? t('projects.experimentHistory.notCaptured')}
            </span>,
          ],
        ]}
      />
      <section aria-label={t('projects.experimentHistory.knockOn.title')}>
        <SectionHeading as="h3" level="group" className="mb-2">
          {t('projects.experimentHistory.knockOn.title')}
        </SectionHeading>
        {effects.length ? (
          <ul className="space-y-2">
            {effects.map((effect) => {
              const item = describeAuditEvent(effect)

              return (
                <li key={effect.id}>
                  {item.action} {item.subject}
                  {item.changes.map((change) => (
                    <div key={change.label}>
                      {change.label}: {change.from ?? '—'} → {change.to ?? '—'}
                    </div>
                  ))}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-fg-muted">
            {t('projects.experimentHistory.knockOn.none')}
          </p>
        )}
      </section>
      <p className="text-label text-fg-muted">
        {t('projects.experimentHistory.systemWritten')}
      </p>
    </aside>
  )
}
