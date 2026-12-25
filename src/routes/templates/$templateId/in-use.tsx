import { SearchableSelect } from '#/components/record-picker/searchable-select'
import { useMemo } from 'react'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { z } from 'zod'

import { EmptyState } from '#/components/ui/empty-state'
import { Notice } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Status } from '#/components/ui/status'
import { Select } from '#/components/ui/select'
import {
  RegistryGrid,
  rightAligned,
} from '#/components/inventory/registry-grid'
import type { RegistryColumn } from '#/components/inventory/registry-grid'
import { useUserNames } from '#/lib/user-names'
import {
  filterInUseRecords,
  inUseStaleness,
} from '#/lib/notebook-template-usage'
import type { TemplateUsageRecord } from '#/lib/notebook-template-usage'
import {
  publishedTemplateVersion,
  useTemplateMadeCount,
  useTemplateProjects,
  useTemplateUsers,
  useTemplateVersions,
} from '#/components/templates/templates-data'
import type { NotebookTemplateVersion } from '#/lib/notebook-template-data'
import { formatDate } from '#/lib/format-date'
import { statusTone, statusWord } from '#/lib/status-words'
import { t } from '#/copy'
import { SectionHeading } from '#/components/ui/section-heading'
import { Field } from '#/components/ui/input'

import { VersionStatus } from './-version-status'

interface InUseSearch {
  version?: string
  project?: string
  state?: 'denied'
}

const inUseSearchSchema = z.object({
  version: z.string().optional().catch(undefined),
  project: z.string().optional().catch(undefined),
  state: z.literal('denied').optional().catch(undefined),
})

export const Route = createFileRoute('/templates/$templateId/in-use')({
  validateSearch: (search): InUseSearch => inUseSearchSchema.parse(search),
  component: TemplateInUse,
})

function updateCell(
  record: TemplateUsageRecord,
  version: NotebookTemplateVersion | undefined,
  current: NotebookTemplateVersion | undefined,
) {
  if (!current || !version || version.id === current.id) return null

  if (record.locked_at) {
    return (
      <span className="text-label text-fg-muted">
        {t('library.templates.inUse.staysOnV', { version: version.version })}
      </span>
    )
  }

  if (record.status.toLowerCase().includes('review')) {
    return (
      <span className="text-label text-fg-muted">
        {t('library.templates.inUse.updateAfterReview')}
      </span>
    )
  }

  return (
    <Link
      to="/templates/$templateId/update"
      params={{ templateId: version.templateId }}
      search={{ record: record.id }}
      className="text-label"
    >
      {t('library.templates.inUse.updateAvailable')}
    </Link>
  )
}

function inUseRecordColumns({
  projects,
  userLabel,
  version,
  current,
}: {
  projects: ReadonlyMap<string, string> | undefined
  userLabel: (userId: string) => string
  version: NotebookTemplateVersion
  current: NotebookTemplateVersion | undefined
}): RegistryColumn<TemplateUsageRecord>[] {
  return [
    {
      id: 'record',
      header: t('library.templates.inUse.record'),
      meta: { grow: true, headerClassName: 'pl-3!', cellClassName: 'pl-3!' },
      cell: ({ row }) => (
        <>
          <Link
            to="/experiments/$expId"
            params={{ expId: row.original.id }}
            className="mono"
          >
            {row.original.identifier}
          </Link>
          <span className="block truncate text-label text-fg-muted">
            {row.original.title}
          </span>
        </>
      ),
    },
    {
      id: 'project',
      header: t('library.templates.inUse.project'),
      meta: { cellClassName: 'text-fg-muted' },
      cell: ({ row }) =>
        row.original.project_id
          ? (projects?.get(row.original.project_id) ?? row.original.project_id)
          : '—',
    },
    {
      id: 'owner',
      header: t('library.templates.inUse.owner'),
      meta: { cellClassName: 'text-fg-muted' },
      cell: ({ row }) =>
        row.original.created_by_user_id
          ? userLabel(row.original.created_by_user_id)
          : '—',
    },
    {
      id: 'status',
      header: t('library.templates.inUse.status'),
      cell: ({ row }) => {
        const status = row.original.locked_at ? 'signed' : row.original.status

        return (
          <Status tone={statusTone(status, 'experiment')}>
            {statusWord(status, 'experiment')}
          </Status>
        )
      },
    },
    {
      id: 'pinned',
      header: t('library.templates.inUse.pinnedSince'),
      meta: { cellClassName: 'text-fg-muted' },
      cell: ({ row }) => formatDate(row.original.created_at),
    },
    {
      id: 'update',
      header: t('library.templates.inUse.update'),
      meta: {
        ...rightAligned<TemplateUsageRecord>().meta,
        headerClassName: 'pr-3! text-right',
        cellClassName: 'pr-3! text-right',
      },
      cell: ({ row }) => updateCell(row.original, version, current),
    },
  ]
}

function InUseNotices({
  restrictedView,
  unlistedCount,
  unlistedNotice,
  rowCount,
  behind,
  updatable,
  stays,
  currentVersion,
  versionFilterIsStale,
  onClearFilters,
}: {
  restrictedView: boolean
  unlistedCount: number
  unlistedNotice: string
  rowCount: number
  behind: number
  updatable: number
  stays: number
  currentVersion: number | undefined
  versionFilterIsStale: boolean
  onClearFilters: () => void
}) {
  const staleness = [
    t('library.templates.inUse.recordsOnOlderVersions', { count: behind }),
    updatable > 0
      ? t('library.templates.inUse.canMoveToVNow', {
          updatable,
          version: currentVersion ?? 0,
        })
      : '',
    stays > 0
      ? t('library.templates.inUse.signedRecordsStayWhereThey', {
          count: stays,
        })
      : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <>
      {restrictedView ? (
        <Notice tone="info" className="mb-3" icon="lock">
          {t(
            unlistedCount > 0
              ? 'library.templates.inUse.youCanSeeRecordsHere'
              : 'library.templates.inUse.youCanSeeRecordsHereAskLead',
            { unlistedNotice, count: rowCount },
          )}
        </Notice>
      ) : null}
      {behind > 0 && currentVersion !== undefined ? (
        <Notice tone="info" className="mb-3" icon="warn">
          {staleness}
        </Notice>
      ) : null}
      {versionFilterIsStale ? (
        <Notice
          tone="warn"
          className="mb-3"
          action={
            <Button size="sm" onClick={onClearFilters}>
              {t('library.templates.inUse.clearFilters')}
            </Button>
          }
        >
          {t('library.templates.inUse.thisFilterNamesAVersion')}
        </Notice>
      ) : null}
    </>
  )
}

function InUseFilters({
  versions,
  projects,
  projectIds,
  versionFilter,
  projectFilter,
  filtersActive,
  filteredCount,
  rowCount,
  onVersion,
  onProject,
  onClear,
}: {
  versions: readonly NotebookTemplateVersion[]
  projects: ReadonlyMap<string, string> | undefined
  projectIds: string[]
  versionFilter: string | undefined
  projectFilter: string | undefined
  filtersActive: boolean
  filteredCount: number
  rowCount: number
  onVersion: (value: string | undefined) => void
  onProject: (value: string | undefined) => void
  onClear: () => void
}) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3">
      <Field
        label={t('library.templates.inUse.version')}
        className="flex-row items-center gap-1.5"
      >
        <Select
          aria-label={t('library.templates.inUse.filterByVersion')}
          size="sm"
          value={versionFilter ?? ''}
          onChange={(e) => onVersion(e.target.value || undefined)}
        >
          <option value="">{t('library.templates.inUse.allVersions')}</option>
          {versions.map((v) => (
            <option key={v.id} value={v.id}>
              v{v.version}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        label={t('library.templates.inUse.project')}
        className="flex-row items-center gap-1.5"
      >
        <SearchableSelect
          noun="project"
          aria-label={t('library.templates.inUse.filterByProject')}
          size="sm"
          value={projectFilter ?? ''}
          onValueChange={(value) => onProject(value || undefined)}
        >
          <option value="">{t('library.templates.inUse.allProjects')}</option>
          {projectIds.map((id) => (
            <option key={id} value={id}>
              {projects?.get(id) ?? id}
            </option>
          ))}
        </SearchableSelect>
      </Field>
      {filtersActive ? (
        <Button size="sm" onClick={onClear}>
          {t('library.templates.inUse.clearFilters')}
        </Button>
      ) : null}
      <span className="num text-label text-fg-muted">
        {t('library.templates.inUse.of', {
          filtered: filteredCount,
          rows: rowCount,
        })}
      </span>
    </div>
  )
}

function InUseGroups({
  groups,
  current,
  projects,
  userLabel,
  onClear,
}: {
  groups: readonly {
    version: NotebookTemplateVersion
    records: TemplateUsageRecord[]
  }[]
  current: NotebookTemplateVersion | undefined
  projects: ReadonlyMap<string, string> | undefined
  userLabel: (userId: string) => string
  onClear: () => void
}) {
  if (groups.length === 0)
    return (
      <EmptyState
        icon="search"
        title={t('library.templates.inUse.noRecordsMatchTheseFilters')}
        description={t('library.templates.inUse.tryAnotherVersionOrProject')}
        action={
          <Button size="sm" onClick={onClear}>
            {t('library.templates.inUse.clearFilters')}
          </Button>
        }
      />
    )

  return (
    <div className="flex flex-col gap-6">
      {groups.map(({ version, records }) => (
        <section
          key={version.id}
          aria-label={t('library.templates.inUse.version2', {
            version: version.version,
          })}
        >
          <SectionHeading className="mb-1 flex items-center gap-2">
            v{version.version}
            <VersionStatus
              version={version}
              currentId={current?.id}
              inUse={records.length > 0}
            />
            <span className="num text-label font-normal text-fg-muted">
              {t('library.templates.inUse.records', {
                count: records.length,
              })}
            </span>
          </SectionHeading>
          <div className="overflow-hidden rounded-md border border-border">
            <RegistryGrid
              label={t('library.templates.inUse.recordsOnVersion', {
                version: version.version,
              })}
              rows={records}
              columns={inUseRecordColumns({
                projects,
                userLabel,
                version,
                current,
              })}
              getRowId={(record) => record.id}
              selectable={false}
            />
          </div>
        </section>
      ))}
    </div>
  )
}

function TemplateInUse() {
  const { templateId } = Route.useParams()

  const {
    version: versionFilter,
    project: projectFilter,
    state,
  } = Route.useSearch()

  const navigate = useNavigate()
  const versions = useTemplateVersions(templateId)
  const list = [...(versions.data ?? [])].sort((a, b) => b.version - a.version)
  const current = publishedTemplateVersion(list)
  const users = useTemplateUsers(list.map((v) => v.id))

  const names = useUserNames(
    (users.data ?? []).map((r) => r.created_by_user_id ?? '').filter(Boolean),
  )

  const rows = useMemo(() => users.data ?? [], [users.data])

  const made = useTemplateMadeCount(list.map((v) => v.id))

  const unlistedCount =
    made.data === undefined ? 0 : Math.max(0, made.data - rows.length)

  const restrictedView = state === 'denied' || unlistedCount > 0

  const unlistedNotice =
    unlistedCount > 0
      ? t('library.templates.inUse.unlistedNotice', { count: unlistedCount })
      : t('library.templates.inUse.aRecordMadeFromThis')

  const unlistedEmptyBody = t('library.templates.inUse.unlistedEmptyBody', {
    count: unlistedCount,
  })

  const projects = useTemplateProjects(
    rows.map((row) => row.project_id).filter((id): id is string => Boolean(id)),
  )

  const projectIds = useMemo(
    () =>
      [...new Set(rows.map((row) => row.project_id))]
        .filter((id): id is string => Boolean(id))
        .sort((a, b) =>
          (projects.data?.get(a) ?? a).localeCompare(
            projects.data?.get(b) ?? b,
          ),
        ),
    [rows, projects.data],
  )

  const filtered = filterInUseRecords(rows, {
    versionId: versionFilter,
    projectId: projectFilter,
  })

  const groups = useMemo(() => {
    const byVersion = new Map<string, TemplateUsageRecord[]>()

    for (const record of filtered) {
      const key = record.source_notebook_template_version_id ?? ''
      const bucket = byVersion.get(key) ?? []
      bucket.push(record)
      byVersion.set(key, bucket)
    }

    return list
      .map((version) => ({ version, records: byVersion.get(version.id) ?? [] }))
      .filter((group) => group.records.length)
  }, [filtered, list])

  const staleness = inUseStaleness(rows, current?.id)
  const filtersActive = Boolean(versionFilter || projectFilter)

  const versionFilterIsStale = Boolean(
    versionFilter && !list.some((v) => v.id === versionFilter),
  )

  const clearFilters = () =>
    void navigate({
      to: '/templates/$templateId/in-use',
      params: { templateId },
      search: {},
      replace: true,
    })

  const updateSearch = (patch: InUseSearch) =>
    void navigate({
      to: '/templates/$templateId/in-use',
      params: { templateId },

      // SAFETY: the router applies this updater to the destination route's current search, which the union type cannot express.
      search: ((s: Record<string, string | number | boolean | undefined>) => ({
        ...s,
        ...patch,
      })) as never,
      replace: true,
    })

  if (!rows.length) {
    return (
      <div className="px-4 py-4 md:px-6">
        {unlistedCount > 0 ? (
          <EmptyState
            icon="lock"
            title={t('library.templates.inUse.noRecordsYouCanAccess')}
            description={unlistedEmptyBody}
          />
        ) : (
          <EmptyState
            icon="template"
            title={t('library.templates.inUse.noRecordsUseThisTemplate')}
            description={
              current
                ? t('library.templates.inUse.recordsMadeFromVAppearHere', {
                    version: current.version,
                  })
                : t('library.templates.inUse.recordsMadeFromTemplateAppearHere')
            }
          />
        )}
      </div>
    )
  }

  return (
    <div className="min-w-0 flex-1 overflow-auto px-4 py-4 md:px-6">
      <InUseNotices
        restrictedView={restrictedView}
        unlistedCount={unlistedCount}
        unlistedNotice={unlistedNotice}
        rowCount={rows.length}
        behind={staleness.behind}
        updatable={staleness.updatable}
        stays={staleness.stays}
        currentVersion={current?.version}
        versionFilterIsStale={versionFilterIsStale}
        onClearFilters={clearFilters}
      />
      <InUseFilters
        versions={list}
        projects={projects.data}
        projectIds={projectIds}
        versionFilter={versionFilter}
        projectFilter={projectFilter}
        filtersActive={filtersActive}
        filteredCount={filtered.length}
        rowCount={rows.length}
        onVersion={(value) => updateSearch({ version: value })}
        onProject={(value) => updateSearch({ project: value })}
        onClear={clearFilters}
      />
      <InUseGroups
        groups={groups}
        current={current}
        projects={projects.data}
        userLabel={names.userLabel}
        onClear={clearFilters}
      />
    </div>
  )
}
