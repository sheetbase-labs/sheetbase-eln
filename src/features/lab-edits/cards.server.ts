import {
  instrumentLabel,
  resolveInstrument,
} from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import {
  buildCard,
  cardDefs,
  cardSpec,
} from '#/lib/assistant-call-cards.server'
import type { CardBuilt } from '#/lib/assistant-call-cards.server'
import type { RpcArgument } from '#/lib/assistant-call-cards'
import { pick } from '#/lib/assistant-upkeep.server'
import type { Lookup } from '#/lib/assistant-upkeep.server'

import { LAB_EDITS_CARDS, labEditsSchemas } from './cards'
import type { LabEditsKind, LabEditsProposeToolName } from './cards'
import type { ToolArguments } from '../define.server'

const S = labEditsSchemas
const C = LAB_EDITS_CARDS

const quote = (text: string) => encodeURIComponent(text)

const norm = (text: string) => text.trim().toLowerCase()

type Change = CardBuilt['changes'][number]

const change = (
  label: string,
  before: string | number | null | undefined,
  after: string | number | null | undefined,
): Change[] =>
  after === undefined
    ? []
    : [
        {
          label,
          before:
            before === null || before === undefined ? null : String(before),
          after: after === null || after === '' ? '(empty)' : String(after),
        },
      ]

function given(params: Readonly<Record<string, RpcArgument | undefined>>) {
  const out: Record<string, RpcArgument> = {}

  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) out[name] = value
  }

  return out
}

const nothing = (what: string) => `Say what to change about ${what}.`

interface InstrumentRow {
  id: string
  name: string
  display_id: string | null
  instrument_type: string
  vendor: string | null
  model: string | null
  serial_number: string | null
  location: string | null
}

interface ResourceRow {
  id: string
  name: string
  code: string
  resource_type: string
  location: string | null
  capacity: number
  timezone: string
  status: string
}

interface ScheduleRow {
  id: string
  title: string
  kind: string
  frequency: string
  interval_count: number
  status: string
  ends_on: string | null
  max_occurrences: number | null
  start_time: string | null
  end_time: string | null
}

async function findResource(
  context: LabToolContext,
  wanted: string,
  status: 'active' | 'inactive',
): Promise<Lookup<ResourceRow>> {
  const rows = await context.client.list<ResourceRow>(
    'calendar_resources',
    `?workspace_id=eq.${quote(context.workspaceId)}&resource_type=neq.instrument&status=eq.${status}&select=id,name,code,resource_type,location,capacity,timezone,status&order=name.asc&limit=500`,
  )

  const lower = norm(wanted)

  const partial = rows.filter((row) =>
    `${row.name} ${row.code}`.toLowerCase().includes(lower),
  )

  return pick(
    partial,
    wanted,
    status === 'active'
      ? 'room, hood or bench'
      : 'archived room, hood or bench',
    (row) => `${row.name} (${row.code})`,
    (row) => norm(row.name) === lower || norm(row.code) === lower,
  )
}

const specs = [
  cardSpec({
    tool: C['instrument.update'].tool,
    kind: 'instrument.update' as const,
    description:
      'Propose changing an instrument’s details: name, type, make, model, serial number or place. For people who manage instruments.',
    schema: S.instrumentUpdate,
    build: async (input, context) => {
      const found = await resolveInstrument(
        context.client,
        context.workspaceId,
        input.instrument,
      )

      if (!found.ok) return found.message
      const label = instrumentLabel(found.instrument)

      const rows = await context.client.list<InstrumentRow>(
        'instruments',
        `?id=eq.${quote(found.instrument.id)}&select=id,name,display_id,instrument_type,vendor,model,serial_number,location&limit=1`,
      )

      const row = rows.at(0)

      const changes = [
        ...change('Name', row?.name, input.name?.trim()),
        ...change('Type', row?.instrument_type, input.instrumentType),
        ...change('Make', row?.vendor, input.vendor?.trim()),
        ...change('Model', row?.model, input.model?.trim()),
        ...change(
          'Serial number',
          row?.serial_number,
          input.serialNumber?.trim(),
        ),
        ...change('Place', row?.location, input.location?.trim()),
      ]

      if (changes.length === 0) return nothing(label)

      return {
        target: label,
        changes,
        params: given({
          p_instrument_id: found.instrument.id,
          p_name: input.name?.trim(),
          p_instrument_type: input.instrumentType,
          p_vendor: input.vendor?.trim(),
          p_model: input.model?.trim(),
          p_serial_number: input.serialNumber?.trim(),
          p_location: input.location?.trim(),
        }),
        openHref: `/instruments/${found.instrument.id}`,
      }
    },
  }),
  cardSpec({
    tool: C['resource.update'].tool,
    kind: 'resource.update' as const,
    description:
      'Propose renaming, moving or resizing a bookable room, hood or bench (not an instrument).',
    schema: S.resourceUpdate,
    build: async (input, context) => {
      const found = await findResource(context, input.resource, 'active')

      if (!found.ok) return found.message
      const row = found.value

      const changes = [
        ...change('Name', row.name, input.name?.trim()),
        ...change('Code', row.code, input.code?.trim()),
        ...change('Kind', row.resource_type, input.resourceType),
        ...change('Where', row.location, input.location?.trim()),
        ...change('Capacity', row.capacity, input.capacity),
        ...change('Time zone', row.timezone, input.timezone),
      ]

      if (changes.length === 0) return nothing(row.name)

      return {
        target: `${row.name} (${row.code})`,
        changes,
        params: given({
          p_resource_id: row.id,
          p_name: input.name?.trim(),
          p_code: input.code?.trim(),
          p_resource_type: input.resourceType,
          p_location: input.location?.trim(),
          p_capacity: input.capacity,
          p_timezone: input.timezone,
        }),
        openHref: '/settings/lab/instruments',
      }
    },
  }),
  cardSpec({
    tool: C['resource.archive'].tool,
    kind: 'resource.archive' as const,
    description:
      'Propose putting a bookable room, hood or bench away so it can no longer be booked, or bringing an archived one back.',
    schema: S.resourceArchive,
    build: async (input, context) => {
      const found = await findResource(
        context,
        input.resource,
        input.archived ? 'active' : 'inactive',
      )

      if (!found.ok) return found.message

      return {
        target: `${found.value.name} (${found.value.code})`,
        changes: [
          {
            label: 'Bookable',
            before: input.archived ? 'In use' : 'Archived',
            after: input.archived ? 'Archived' : 'In use',
          },
        ],
        params: { p_resource_id: found.value.id, p_archived: input.archived },
        openHref: '/settings/lab/instruments',
      }
    },
  }),
  cardSpec({
    tool: C['recurring.update'].tool,
    kind: 'recurring.update' as const,
    description:
      'Propose changing a repeating booking or experiment you set up: its title, how often it repeats, when it ends, its times or notes. Bookings still ahead are made again to the new pattern.',
    schema: S.recurringUpdate,
    build: async (input, context) => {
      const rows = await context.client.list<ScheduleRow>(
        'recurring_schedules',
        `?workspace_id=eq.${quote(context.workspaceId)}&status=neq.ended&select=id,title,kind,frequency,interval_count,status,ends_on,max_occurrences,start_time,end_time&order=title.asc&limit=200`,
      )

      const lower = norm(input.schedule)

      const normed = rows.map((row) => ({ row, title: norm(row.title) }))

      const found = pick(
        normed
          .filter((entry) => entry.title.includes(lower))
          .map((entry) => entry.row),
        input.schedule,
        'repeating booking or experiment',
        (row) => row.title,
        (row) => norm(row.title) === lower,
      )

      if (!found.ok) return found.message
      const row = found.value

      const changes = [
        ...change('Title', row.title, input.newTitle?.trim()),
        ...change('Repeats', row.frequency, input.frequency),
        ...change('Every', row.interval_count, input.every),
        ...change(
          'On days',
          null,
          input.weekdays ? input.weekdays.join(', ') : undefined,
        ),
        ...change('Ends on', row.ends_on, input.noEnd ? '' : input.endsOn),
        ...change(
          'Runs',
          row.max_occurrences,
          input.noEnd ? '' : input.maxRuns,
        ),
        ...change('Starts at', row.start_time?.slice(0, 5), input.startTime),
        ...change('Ends at', row.end_time?.slice(0, 5), input.endTime),
        ...change('Notes', null, input.notes?.trim()),
      ]

      if (changes.length === 0) return nothing(row.title)

      return {
        target: row.title,
        changes,
        params: given({
          p_schedule_id: row.id,
          p_title: input.newTitle?.trim(),
          p_frequency: input.frequency,
          p_interval_count: input.every,
          p_weekdays: input.weekdays,
          p_ends_on: input.endsOn,
          p_max_occurrences: input.maxRuns,
          p_clear_end: input.noEnd,
          p_start_time: input.startTime,
          p_end_time: input.endTime,
          p_notes: input.notes?.trim(),
        }),
        openHref: '/calendar',
      }
    },
  }),
]

export function isLabEditsProposalTool(
  name: string,
): name is LabEditsProposeToolName {
  return specs.some((spec) => spec.tool === name)
}

export const labEditsProposalDefs = () => cardDefs(specs)

export const buildLabEditsProposal = (
  name: LabEditsProposeToolName,
  args: ToolArguments,
  context: LabToolContext,
) =>
  buildCard<LabEditsProposeToolName, LabEditsKind>(specs, name, args, context)

export const BUILT_KINDS: readonly LabEditsKind[] = specs.map(
  (spec) => spec.kind,
)
