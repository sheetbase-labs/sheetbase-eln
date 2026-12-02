import { z } from 'zod'

import {
  ALIAS_ADD_TOOL,
  ALIAS_REMOVE_TOOL,
  EXPERIMENT_DELETE_DRAFT_TOOL,
  EXPERIMENT_OUTCOME_TOOL,
  EXPERIMENT_PROPOSE_TOOL_NAMES,
  EXPERIMENT_START_TOOL,
  EXPERIMENT_STATUS_TOOL,
  LABEL_TEMPLATE_ARCHIVE_TOOL,
  proposeAliasAddSchema,
  proposeAliasRemoveSchema,
  proposeExperimentDeleteDraftSchema,
  proposeExperimentOutcomeSchema,
  proposeExperimentStartSchema,
  proposeExperimentStatusSchema,
  proposeLabelTemplateArchiveSchema,
} from './assistant-experiments'
import type {
  ExperimentAction,
  ExperimentProposeToolName,
} from './assistant-experiments'
import { invalid, likeValue, toolDef } from './assistant-lab-tools.server'
import type { LabToolContext } from './assistant-lab-tools.server'
import type { ProviderToolDef } from './ai-providers/types'
import type { AssistantProposal, ProposalChange } from './assistant-proposals'
import type { DataClient } from './data-client'
import { recordPath } from './navigation'
import { fetchRecordWorkflow } from './record-workflows'
import type { RecordWorkflow } from './record-workflows'

/**
 * Experiments, record aliases and label templates from the
 * assistant (see `assistant-experiments.ts`). Each builder finds what the
 * person named under their own access and returns a card saying exactly what
 * will change. Nothing is written here.
 */

const NOTE =
  'The person sees a card and presses a button to do it; nothing changes until they do.'

export type ExperimentOutcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

type Lookup<T> = { ok: true; value: T } | { ok: false; message: string }

/** The proposal tools, as a set the dispatcher can test raw tool names against. */
const experimentProposeToolNames = new Set<string>(
  EXPERIMENT_PROPOSE_TOOL_NAMES,
)

export const isExperimentProposalTool = (
  name: string,
): name is ExperimentProposeToolName => experimentProposeToolNames.has(name)

export function experimentProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      EXPERIMENT_START_TOOL,
      `Propose starting an experiment that already exists as a draft, named by its id or title. To make a new experiment from a template, use the start from template tool instead. ${NOTE}`,
      proposeExperimentStartSchema,
    ),
    toolDef(
      EXPERIMENT_STATUS_TOOL,
      `Propose putting an experiment on hold, resuming it or finishing it, with a reason. ${NOTE}`,
      proposeExperimentStatusSchema,
    ),
    toolDef(
      EXPERIMENT_OUTCOME_TOOL,
      `Propose recording what an experiment showed against its hypothesis: supported, refuted or inconclusive. Only when the person has said what it showed. ${NOTE}`,
      proposeExperimentOutcomeSchema,
    ),
    toolDef(
      EXPERIMENT_DELETE_DRAFT_TOOL,
      `Propose deleting a draft experiment that was never submitted. Only its author or an admin can. ${NOTE}`,
      proposeExperimentDeleteDraftSchema,
    ),
    toolDef(
      ALIAS_ADD_TOOL,
      `Propose giving a record another name it can be found by, such as a supplier code or an old id. ${NOTE}`,
      proposeAliasAddSchema,
    ),
    toolDef(
      ALIAS_REMOVE_TOOL,
      `Propose taking one of a record's other names off it. ${NOTE}`,
      proposeAliasRemoveSchema,
    ),
    toolDef(
      LABEL_TEMPLATE_ARCHIVE_TOOL,
      `Propose archiving a label template so it is no longer offered when printing, or bringing one back. ${NOTE}`,
      proposeLabelTemplateArchiveSchema,
    ),
  ]
}

// ---------------------------------------------------------------------------
// Lookups, as the person.
// ---------------------------------------------------------------------------

interface RecordRow {
  id: string
  identifier: string
  title: string
  kind: string
  status: string
  created_by_user_id: string | null
}

function pick<T>(
  rows: readonly T[],
  wanted: string,
  what: string,
  label: (row: T) => string,
  exact: (row: T) => boolean,
): Lookup<T> {
  const exacts = rows.filter(exact)

  if (exacts.length === 1) return { ok: true, value: exacts[0] }

  if (rows.length === 1) return { ok: true, value: rows[0] }

  if (rows.length === 0)
    return { ok: false, message: `No ${what} matches "${wanted}".` }

  return {
    ok: false,
    message: `More than one ${what} matches "${wanted}": ${rows
      .slice(0, 8)
      .map(label)
      .join(', ')}. Ask the person which one, naming these.`,
  }
}

async function findRecord(
  client: DataClient,
  text: string,
  kind?: string,
): Promise<Lookup<RecordRow>> {
  const like = likeValue(text)

  const rows = await client.list<RecordRow>(
    'records',
    `?deleted_at=is.null${kind ? `&kind=eq.${kind}` : ''}&or=(identifier.ilike.${like},title.ilike.${like})&select=id,identifier,title,kind,status,created_by_user_id&order=updated_at.desc&limit=6`,
  )

  const lower = text.trim().toLowerCase()

  return pick(
    rows,
    text,
    kind ?? 'record',
    (row) => `${row.identifier} ${row.title}`,
    (row) =>
      row.identifier.toLowerCase() === lower ||
      row.title.toLowerCase() === lower,
  )
}

// ---------------------------------------------------------------------------
// Cards.
// ---------------------------------------------------------------------------

const fail = (message: string): ExperimentOutcome => ({ ok: false, message })

function card(
  tool: ExperimentProposeToolName,
  input: { title: string; summary: string },
  rest: {
    target: string
    deepLink: string | null
    changes: ProposalChange[]
    action: ExperimentAction
  },
): ExperimentOutcome {
  return {
    ok: true,
    proposal: { tool, title: input.title, summary: input.summary, ...rest },
  }
}

const STATUS_WORDS = new Map<string, string>([
  ['draft', 'Draft'],
  ['in_progress', 'In progress'],
  ['on_hold', 'On hold'],
  ['completed', 'Completed'],
])

const statusWord = (status: string, workflow?: OwnWorkflow) =>
  workflow?.statuses.find((s) => s.key === status)?.label ??
  STATUS_WORDS.get(status) ??
  status

/** The lab's own workflow, or null when the experiment follows the built-in one. */
type OwnWorkflow = Pick<RecordWorkflow, 'statuses'>

async function ownWorkflow(client: DataClient): Promise<OwnWorkflow | null> {
  try {
    const workflow = await fetchRecordWorkflow(client, 'experiment')

    return workflow.source === 'built_in' ? null : workflow
  } catch {
    return null
  }
}

const categoryOf = (workflow: OwnWorkflow, key: string) =>
  workflow.statuses.find((s) => s.key === key)?.category

/**
 * The status key a lab's own workflow gives one of the three words: its first
 * active step for "in progress", its first step with a `done` category for
 * "completed", a step called on_hold (or an active one with that word) for a
 * pause. Null when the workflow has no such step.
 */
function ownStatusFor(
  workflow: OwnWorkflow,
  word: 'on_hold' | 'in_progress' | 'completed',
): string | null {
  const steps = workflow.statuses.filter((s) => s.setBy == null)

  const named = steps.find((s) => s.key === word)

  if (named) return named.key

  if (word === 'in_progress')
    return steps.find((s) => s.category === 'active')?.key ?? null

  if (word === 'completed')
    return steps.find((s) => s.category === 'done')?.key ?? null

  return steps.filter((s) => s.category === 'active').at(1)?.key ?? null
}

const OUTCOME_WORDS = new Map<string, string>([
  ['supported', 'Supported'],
  ['refuted', 'Refuted'],
  ['inconclusive', 'Inconclusive'],
])

const experimentLink = (id: string) => `/experiments/${id}/summary`
const label = (row: RecordRow) => `${row.identifier} · ${row.title}`

function parse<T extends z.ZodType>(
  schema: T,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Raw tool arguments from the assistant; this is the decoder that runs the tool's own schema before anything else reads them.
  args: unknown,
): { ok: true; data: z.infer<T> } | { ok: false; message: string } {
  const parsed = schema.safeParse(args)

  return parsed.success
    ? { ok: true, data: parsed.data }
    : { ok: false, message: invalid(parsed.error) }
}

/** What a model sends when it means "make one from a template" but names the draft tool. */
const templateStartMistake = z
  .looseObject({
    experiment: z.undefined().optional(),
    template: z.string().optional(),
    project: z.string().optional(),
  })
  .refine(
    (given) => given.template !== undefined || given.project !== undefined,
  )

export async function buildExperimentProposal(
  name: ExperimentProposeToolName,
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- Raw tool arguments from the assistant; every case below decodes them with its own experiment schema before building a proposal.
  args: unknown,
  context: LabToolContext,
): Promise<ExperimentOutcome> {
  const client = context.client

  switch (name) {
    case EXPERIMENT_START_TOOL: {
      // A model that means "start one from a template" sometimes uses this
      // tool, which starts a draft that already exists. Route it to the
      // template card instead of failing on keys this tool does not take.
      if (templateStartMistake.safeParse(args).success) {
        const { buildPlanningProposal } =
          await import('./assistant-planning.server')

        const { EXPERIMENT_FROM_TEMPLATE_TOOL } =
          await import('./assistant-planning')

        return buildPlanningProposal(
          EXPERIMENT_FROM_TEMPLATE_TOOL,
          args,
          context,
        )
      }

      const input = parse(proposeExperimentStartSchema, args)

      if (!input.ok) return fail(input.message)

      const found = await findRecord(
        client,
        input.data.experiment,
        'experiment',
      )

      if (!found.ok) return fail(found.message)
      const row = found.value

      const own = await ownWorkflow(client)

      if (
        own
          ? categoryOf(own, row.status) !== 'not_started'
          : row.status !== 'draft'
      )
        return fail(
          `${row.identifier} is already ${statusWord(row.status, own ?? undefined)}.`,
        )

      return card(name, input.data, {
        target: label(row),
        deepLink: experimentLink(row.id),
        changes: [
          {
            label: 'Status',
            before: statusWord(row.status, own ?? undefined),
            after:
              (own &&
                statusWord(ownStatusFor(own, 'in_progress') ?? '', own)) ||
              'In progress',
          },
        ],
        action: {
          kind: 'experiments.start',
          recordId: row.id,
          reason: input.data.reason ?? null,
        },
      })
    }

    case EXPERIMENT_STATUS_TOOL: {
      const input = parse(proposeExperimentStatusSchema, args)

      if (!input.ok) return fail(input.message)

      const found = await findRecord(
        client,
        input.data.experiment,
        'experiment',
      )

      if (!found.ok) return fail(found.message)
      const row = found.value

      const own = await ownWorkflow(client)
      let target: string = input.data.status

      if (own) {
        const key = ownStatusFor(own, input.data.status)

        if (!key)
          return fail(
            `This lab's workflow has no step for "${input.data.status}". Its steps are ${own.statuses.map((s) => s.label).join(', ')}.`,
          )
        target = key
      }

      if (row.status === target)
        return fail(
          `${row.identifier} is already ${statusWord(row.status, own ?? undefined)}.`,
        )

      return card(name, input.data, {
        target: label(row),
        deepLink: experimentLink(row.id),
        changes: [
          {
            label: 'Status',
            before: statusWord(row.status, own ?? undefined),
            after: statusWord(target, own ?? undefined),
          },
          { label: 'Reason', before: null, after: input.data.reason },
        ],
        action: {
          kind: 'experiments.status',
          recordId: row.id,
          status: target,
          reason: input.data.reason,
        },
      })
    }

    case EXPERIMENT_OUTCOME_TOOL: {
      const input = parse(proposeExperimentOutcomeSchema, args)

      if (!input.ok) return fail(input.message)

      const found = await findRecord(
        client,
        input.data.experiment,
        'experiment',
      )

      if (!found.ok) return fail(found.message)
      const row = found.value

      return card(name, input.data, {
        target: label(row),
        deepLink: experimentLink(row.id),
        changes: [
          {
            label: 'Outcome',
            before: null,
            after: OUTCOME_WORDS.get(input.data.outcome) ?? input.data.outcome,
          },
          ...(input.data.notes
            ? [{ label: 'Notes', before: null, after: input.data.notes }]
            : []),
        ],
        action: {
          kind: 'experiments.outcome',
          recordId: row.id,
          outcome: input.data.outcome,
          notes: input.data.notes ?? null,
        },
      })
    }

    case EXPERIMENT_DELETE_DRAFT_TOOL: {
      const input = parse(proposeExperimentDeleteDraftSchema, args)

      if (!input.ok) return fail(input.message)

      const found = await findRecord(
        client,
        input.data.experiment,
        'experiment',
      )

      if (!found.ok) return fail(found.message)
      const row = found.value

      const own = await ownWorkflow(client)

      if (
        own
          ? categoryOf(own, row.status) !== 'not_started'
          : row.status !== 'draft'
      )
        return fail(
          `${row.identifier} is ${statusWord(row.status, own ?? undefined)}, and only one that has not started can be deleted.`,
        )

      return card(name, input.data, {
        target: label(row),
        deepLink: experimentLink(row.id),
        changes: [
          { label: 'Experiment', before: label(row), after: 'Deleted' },
        ],
        action: { kind: 'experiments.delete_draft', recordId: row.id },
      })
    }

    case ALIAS_ADD_TOOL:
    case ALIAS_REMOVE_TOOL: {
      const adding = name === ALIAS_ADD_TOOL

      const input = parse(
        adding ? proposeAliasAddSchema : proposeAliasRemoveSchema,
        args,
      )

      if (!input.ok) return fail(input.message)
      const found = await findRecord(client, input.data.record)

      if (!found.ok) return fail(found.message)
      const row = found.value
      const alias = input.data.alias.trim()

      const existing = await client.list<{ alias: string }>(
        'record_aliases',
        `?record_id=eq.${row.id}&select=alias`,
      )

      const has = existing.some(
        (a) => a.alias.toLowerCase() === alias.toLowerCase(),
      )

      if (adding && has)
        return fail(`${row.identifier} is already known as ${alias}.`)

      if (!adding && !has)
        return fail(`${row.identifier} has no other name ${alias}.`)

      return card(name, input.data, {
        target: label(row),
        deepLink: recordPath(row.id),
        changes: [
          {
            label: 'Also known as',
            before: adding ? null : alias,
            after: adding ? alias : 'Removed',
          },
        ],
        action: {
          kind: adding ? 'experiments.alias_add' : 'experiments.alias_remove',
          recordId: row.id,
          alias,
        },
      })
    }

    case LABEL_TEMPLATE_ARCHIVE_TOOL: {
      const input = parse(proposeLabelTemplateArchiveSchema, args)

      if (!input.ok) return fail(input.message)
      const like = likeValue(input.data.template)

      const rows = await client.list<{
        id: string
        name: string
        archived_at: string | null
      }>(
        'label_templates',
        `?name=ilike.${like}&select=id,name,archived_at&order=name.asc&limit=6`,
      )

      const lower = input.data.template.trim().toLowerCase()

      const found = pick(
        rows,
        input.data.template,
        'label template',
        (row) => row.name,
        (row) => row.name.toLowerCase() === lower,
      )

      if (!found.ok) return fail(found.message)
      const row = found.value
      const archived = row.archived_at !== null

      if (archived === input.data.archived)
        return fail(
          `${row.name} is already ${archived ? 'archived' : 'offered'}.`,
        )

      return card(name, input.data, {
        target: row.name,
        deepLink: '/settings/lab/storage',
        changes: [
          {
            label: 'Offered when printing',
            before: archived ? 'No' : 'Yes',
            after: input.data.archived ? 'No' : 'Yes',
          },
        ],
        action: {
          kind: 'experiments.label_archive',
          templateId: row.id,
          archived: input.data.archived,
        },
      })
    }
  }
}
