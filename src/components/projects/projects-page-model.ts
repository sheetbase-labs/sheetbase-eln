import { t } from '#/copy'
import type { ProjectDetailsInput } from './project-data'
import { archivedModeFor } from './projects-page-filters'
import type { ProjectRow } from './types'
import type { ModelFieldRecordValues } from '#/lib/model-fields'
import type { FilterParam } from '#/lib/search-filter'

export const tabs = [
  'all',
  'mine',
  'inprogress',
  'inreview',
  'archived',
] as const

export type ProjectsTab = (typeof tabs)[number]

export const sorts = ['updated', 'id', 'name'] as const

export type ProjectsSort = (typeof sorts)[number]

export type ArchivedMode = 'include' | 'exclude'

export const tabLabel = (tab: ProjectsTab) =>
  t(`projects.projectsPage.tabs.${tab}`)

export const sortLabel = (sort: ProjectsSort) =>
  t(`projects.projectsPage.sorts.${sort}`)

export const createDisabledReasonText = () =>
  t('projects.projectsPage.createDisabled.reason')

export const createDisabledBodyText = () =>
  t('projects.projectsPage.createDisabled.body')

export interface ProjectsSearch {
  tab?: ProjectsTab
  q?: string

  archived?: ArchivedMode

  filter?: FilterParam
  fields?: string
  sort?: ProjectsSort
  group?: 'none' | 'stage' | 'lead'
  new?: boolean
}

export type NewProjectInput = ProjectDetailsInput & {
  newClientName?: string | null

  customFields?: ModelFieldRecordValues['customFields']

  typeKey?: string | null

  description?: string | null
}

export function inTab(
  p: ProjectRow,
  tabKey: ProjectsTab,
  me: string,
  meId?: string,
): boolean {
  if (tabKey === 'all') return true

  if (tabKey === 'mine') return meId ? p.leadUserId === meId : p.lead === me

  if (tabKey === 'inprogress') return p.status.tone === 'progress'

  if (tabKey === 'inreview') return p.status.tone === 'review'

  return !!p.archived
}

export function tabCounts(
  projects: readonly ProjectRow[],
  search: ProjectsSearch,
  me: string,
  meId?: string,
): Map<ProjectsTab, number> {
  return new Map<ProjectsTab, number>(
    tabs.map((tabKey) => [
      tabKey,
      projects.filter(
        (p) =>
          inTab(p, tabKey, me, meId) &&
          ((search.archived ?? archivedModeFor(tabKey)) === 'include' ||
            !p.archived),
      ).length,
    ]),
  )
}

export function filteredProjects(
  projects: readonly ProjectRow[],
  search: ProjectsSearch,
  me: string,
  meId?: string,
): ProjectRow[] {
  const tab: ProjectsTab = search.tab ?? 'all'
  const q = (search.q ?? '').trim().toLowerCase()

  const matchesQ = (p: ProjectRow) =>
    !q || [p.name, p.id, p.client].some((s) => s.toLowerCase().includes(q))

  return projects.filter((p) => inTab(p, tab, me, meId) && matchesQ(p))
}

export function visibleProjects(
  base: readonly ProjectRow[],
  archived: ArchivedMode,
  sort: ProjectsSort,
): ProjectRow[] {
  return base
    .filter((p) => archived === 'include' || !p.archived)
    .sort((a, b) =>
      sort === 'updated'
        ? b.updated - a.updated || b.id.localeCompare(a.id)
        : sort === 'id'
          ? a.id.localeCompare(b.id)
          : a.name.localeCompare(b.name),
    )
}

export function archivedHiddenBy(
  base: readonly ProjectRow[],
  archived: ArchivedMode,
): number {
  return archived === 'exclude' ? base.filter((p) => p.archived).length : 0
}

export const projectColumnKeys = [
  'client',
  'modality',
  'stage',
  'lead',
  'experiments',
] as const

export type ProjectColumnKey = (typeof projectColumnKeys)[number]

export function projectColumns(hidden: ReadonlySet<string>) {
  const columns: { key: ProjectColumnKey; label: string }[] = []

  for (const key of projectColumnKeys)
    if (!hidden.has(key))
      columns.push({ key, label: t(`projects.projectsPage.columns.${key}`) })

  return columns
}

export function groupedProjects(
  rows: readonly ProjectRow[],
  group: 'none' | 'stage' | 'lead',
): [string | null, ProjectRow[]][] {
  return group === 'none'
    ? [[null, [...rows]]]
    : [...new Set(rows.map((r) => r[group]))].map((g) => [
        g,
        rows.filter((r) => r[group] === g),
      ])
}

export function projectsView(
  projects: readonly ProjectRow[],
  search: ProjectsSearch,
  me: string,
  meId?: string,
) {
  const tab: ProjectsTab = search.tab ?? 'all'
  const archived: ArchivedMode = search.archived ?? archivedModeFor(tab)
  const sort: ProjectsSort = search.sort ?? 'updated'
  const group = search.group ?? 'none'
  const hidden = new Set(search.fields?.split(',').filter(Boolean) ?? [])
  const base = filteredProjects(projects, search, me, meId)
  const rows = visibleProjects(base, archived, sort)

  return {
    tab,
    archived,
    sort,
    group,
    hidden,
    counts: tabCounts(projects, search, me, meId),
    rows,

    inTab: visibleProjects(
      filteredProjects(projects, { ...search, q: undefined }, me, meId),
      archived,
      sort,
    ).length,
    archivedMatches: archivedHiddenBy(base, archived),
    columns: projectColumns(hidden),
    grouped: groupedProjects(rows, group),
  }
}
