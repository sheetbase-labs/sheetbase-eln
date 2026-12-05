import type { FeatureProposalOutcome } from '#/features/define.server'
import type {
  AssistantProposal,
  ProposalChange,
} from '#/lib/assistant-proposals'
import { likeValue } from '#/lib/assistant-lab-tools.server'
import { pick } from '#/lib/assistant-upkeep.server'
import type { Lookup } from '#/lib/assistant-upkeep.server'
import type { DataClient } from '#/lib/data-client'

export const NOTE =
  'The person sees a card and presses a button to do it; nothing changes until they do.'

export const fail = (message: string): FeatureProposalOutcome => ({
  ok: false,
  message,
})

export const same = (a: string | null | undefined, b: string): boolean =>
  a !== null &&
  a !== undefined &&
  a.trim().toLowerCase() === b.trim().toLowerCase()

export const atNoon = (day: string): string => `${day}T12:00:00Z`

export function card(
  tool: AssistantProposal['tool'],
  input: { title: string; summary: string },
  target: string,
  deepLink: string | null,
  changes: ProposalChange[],
  action: NonNullable<AssistantProposal['action']>,
): FeatureProposalOutcome {
  return {
    ok: true,
    proposal: {
      tool,
      title: input.title,
      summary: input.summary,
      target,
      deepLink,
      changes,
      action,
    },
  }
}

interface FindSpec<TRow> {
  table: string

  match: readonly string[]

  select: string

  what: string
  label: (row: TRow) => string

  names: (row: TRow) => readonly (string | null | undefined)[]

  extra?: string
  order?: string
}

export async function find<TRow>(
  client: DataClient,
  wanted: string,
  spec: FindSpec<TRow>,
): Promise<Lookup<TRow>> {
  const like = likeValue(wanted)

  const matches = spec.match
    .map((column) => `${column}.ilike.${like}`)
    .join(',')

  const rows = await client.list<TRow>(
    spec.table,
    `?or=(${matches})${spec.extra ?? ''}&select=${spec.select}&order=${spec.order ?? `${spec.match[0]}.asc`}&limit=6`,
  )

  return pick(rows, wanted, spec.what, spec.label, (row) =>
    spec.names(row).some((name) => same(name, wanted)),
  )
}

export interface RecordRow {
  id: string
  identifier: string
  title: string
  kind: string
  metadata_version: number
}

export function findRecordOf(
  client: DataClient,
  wanted: string,
  what: string,
  kinds: readonly string[],
): Promise<Lookup<RecordRow>> {
  return find<RecordRow>(client, wanted, {
    table: 'records',
    match: ['identifier', 'title'],
    select: 'id,identifier,title,kind,metadata_version',
    what,
    extra: `&deleted_at=is.null&archived_at=is.null&kind=in.(${kinds.map(encodeURIComponent).join(',')})`,
    order: 'identifier.asc',
    label: (row) => `${row.identifier} · ${row.title}`,
    names: (row) => [row.identifier, row.title],
  })
}

export interface MemberRow {
  user_id: string
  name: string
}

export async function findMemberNamed(
  client: DataClient,
  wanted: string,
): Promise<Lookup<MemberRow>> {
  const members = await client.rpc<MemberRow[]>('workspace_members_list', {})
  const lower = wanted.trim().toLowerCase()
  const words = lower.split(/\s+/).filter(Boolean)

  const matches = members.filter((member) =>
    words.every((word) => member.name.toLowerCase().includes(word)),
  )

  return pick(
    matches,
    wanted,
    'person',
    (row) => row.name,
    (row) => row.name.toLowerCase() === lower || row.user_id === wanted.trim(),
  )
}

export const dayText = (iso: string | null | undefined): string =>
  iso ? iso.slice(0, 10) : 'None'
