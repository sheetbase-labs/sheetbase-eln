import { useQuery } from '@tanstack/react-query'

import { createDataClient } from '#/lib/data-client'
import { listWorkspaceMembers } from '#/lib/agent-registry'
import { fetchTermLists } from '#/lib/term-lists'
import { fetchStorageTree } from '#/lib/storage-locations'
import { fetchMyProjectAssignments } from '#/lib/workspace-access'
import { choiceKey } from '#/lib/move-in/check'
import type { ValueChoice } from '#/lib/move-in/check'
import type { ValueRow } from '#/lib/move-in/draft'
import type { MoveTarget } from '#/lib/move-in/kinds'
import { valueKey } from '#/lib/move-in/values'

const client = createDataClient()

export interface Option {
  id: string
  label: string
}

export interface MoveOptions {
  members: Option[]
  projects: Option[]
  terms: Option[]
  rooms: Option[]
  loading: boolean
}

/** What the screens can match values to: members, projects, terms, rooms. */
export function useMoveOptions(workspaceId: string): MoveOptions {
  const members = useQuery({
    queryKey: ['move-in', 'members'],
    queryFn: () => listWorkspaceMembers(client),
    staleTime: 60_000,
  })

  const projects = useQuery({
    queryKey: ['move-in', 'projects'],
    // Only projects the person can add to: a move puts items there as them.
    queryFn: async () => {
      const [all, mine] = await Promise.all([
        client.list<{ id: string; title: string }>(
          'projects',
          '?select=id,title&archived_at=is.null&order=title.asc',
        ),
        fetchMyProjectAssignments(client),
      ])

      const editable = new Set(
        mine.filter((a) => a.can_edit).map((a) => a.project_id),
      )

      return all.filter((p) => editable.has(p.id))
    },
    staleTime: 60_000,
  })

  const terms = useQuery({
    queryKey: ['move-in', 'terms', workspaceId],
    queryFn: () => fetchTermLists(client, workspaceId),
    staleTime: 60_000,
  })

  const rooms = useQuery({
    queryKey: ['move-in', 'rooms'],
    queryFn: () => fetchStorageTree(client, { occupancy: false }),
    staleTime: 60_000,
  })

  const sampleTerms =
    terms.data?.find((l) => /sample/i.test(l.key) && l.lifecycle === 'active')
      ?.terms ?? []

  return {
    members: (members.data ?? []).map((m) => ({
      id: m.user_id,
      label: m.name,
    })),
    projects: (projects.data ?? []).map((p) => ({ id: p.id, label: p.title })),
    terms: sampleTerms
      .filter((t) => t.lifecycle === 'active')
      .map((t) => ({ id: t.id, label: t.label })),
    rooms: (rooms.data?.nodes ?? [])
      .filter((n) => n.level === 'room' && !n.archivedAt)
      .map((n) => ({ id: n.id, label: n.name })),
    loading:
      members.isPending ||
      projects.isPending ||
      terms.isPending ||
      rooms.isPending,
  }
}

/** The options for one matched target. */
export function optionsFor(
  target: MoveTarget,
  options: MoveOptions,
): readonly Option[] {
  if (target === 'type') return options.terms

  if (target === 'firstMadeBy') return options.members

  if (target === 'project') return options.projects

  return []
}

/** A select value for a choice, and back. */
export function choiceToValue(choice: ValueChoice | undefined): string {
  if (!choice) return ''

  if (choice.kind === 'existing') return `e:${choice.id}`

  if (choice.kind === 'new') return 'new'

  if (choice.kind === 'former-member') return 'former'

  return 'empty'
}

export function valueToChoice(
  value: string,
  row: ValueRow,
  options: MoveOptions,
): ValueChoice | undefined {
  const label = row.spellings[0] ?? ''

  if (value === 'new') return { kind: 'new', label }

  if (value === 'former') return { kind: 'former-member', label }

  if (value === 'empty') return { kind: 'leave-empty' }

  if (value.startsWith('e:')) {
    const id = value.slice(2)
    const found = optionsFor(row.target, options).find((o) => o.id === id)

    return found ? { kind: 'existing', id, label: found.label } : undefined
  }

  return undefined
}

/**
 * A first guess for every value: the member, project or term with the same
 * name, else a new term, else a former member. The person only changes
 * what is wrong.
 */
export function guessChoices(
  rows: readonly ValueRow[],
  options: MoveOptions,
  hasFile: (target: MoveTarget) => boolean,
): Map<string, ValueChoice> {
  const out = new Map<string, ValueChoice>()

  for (const row of rows) {
    const label = row.spellings[0] ?? ''

    const match = optionsFor(row.target, options).find((o) =>
      row.spellings.some((s) => valueKey(s) === valueKey(o.label)),
    )

    let choice: ValueChoice | undefined

    if (match) choice = { kind: 'existing', id: match.id, label: match.label }
    else if (row.target === 'firstMadeBy') {
      // Someone in a people file is found by the check itself.
      if (!hasFile('firstMadeBy')) choice = { kind: 'former-member', label }
    } else if (row.target === 'project') {
      if (!hasFile('project')) choice = { kind: 'new', label }
    } else choice = { kind: 'new', label }

    if (choice) out.set(choiceKey(row.target, row.key), choice)
  }

  return out
}
