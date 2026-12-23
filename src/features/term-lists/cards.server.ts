import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { likeValue, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { AssistantProposal } from '#/lib/assistant-proposals'
import { parse, pick } from '#/lib/assistant-upkeep.server'
import type { Lookup } from '#/lib/assistant-upkeep.server'
import type { DataClient } from '#/lib/data-client'

import type { ToolArguments } from '../define.server'
import {
  TERM_LIST_PROPOSE_TOOL_NAMES,
  proposeTermAddSchema,
  proposeTermListArchiveSchema,
  proposeTermListCreateSchema,
  proposeTermListFromFieldSchema,
  proposeTermListUpdateSchema,
  proposeTermRetireSchema,
  proposeTermUpdateSchema,
} from './cards'
import type { TermListProposeToolName } from './cards'
import {
  TERM_ADD_TOOL,
  TERM_LIST_ARCHIVE_TOOL,
  TERM_LIST_CREATE_TOOL,
  TERM_LIST_FROM_FIELD_TOOL,
  TERM_LIST_UPDATE_TOOL,
  TERM_RETIRE_TOOL,
  TERM_UPDATE_TOOL,
} from './operations'

type Outcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

const NOTE =
  'The person sees a card and presses a button to do it; nothing changes until they do.'

const PAGE = '/settings/lab/term-lists'

interface ListRow {
  id: string
  key: string
  label: string
  lifecycle: string
}

interface FieldRow {
  id: string
  kind: string
  field_name: string
  label: string
}

interface TermRow {
  id: string
  key: string
  label: string
  lifecycle: string
  ontology: string | null
  iri: string | null
  ontology_label: string | null
}

export function isTermListProposalTool(
  name: string,
): name is TermListProposeToolName {
  return TERM_LIST_PROPOSE_TOOL_NAMES.includes(name)
}

export function termListProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      TERM_LIST_CREATE_TOOL,
      `Propose adding a lab-wide list of choices (species, tissue, cell line …) that any field can use. For people who may edit the schema. ${NOTE}`,
      proposeTermListCreateSchema,
    ),
    toolDef(
      TERM_LIST_FROM_FIELD_TOOL,
      `Propose making a shared list from the choices of a record field, keeping each choice's key so no stored value changes. The field itself is switched to the list afterwards in a new version of its model. ${NOTE}`,
      proposeTermListFromFieldSchema,
    ),
    toolDef(
      TERM_LIST_UPDATE_TOOL,
      `Propose renaming a shared list or changing its description. ${NOTE}`,
      proposeTermListUpdateSchema,
    ),
    toolDef(
      TERM_LIST_ARCHIVE_TOOL,
      `Propose archiving a shared list so it is no longer offered for new fields, or restoring it. Fields that use it keep it. ${NOTE}`,
      proposeTermListArchiveSchema,
    ),
    toolDef(
      TERM_ADD_TOOL,
      `Propose adding a term to a shared list, optionally linked to a public ontology term (such as NCBITaxon, UBERON or CL) by its source and web address. ${NOTE}`,
      proposeTermAddSchema,
    ),
    toolDef(
      TERM_UPDATE_TOOL,
      `Propose changing a term in a shared list: its name, description or its public ontology term. Its key never changes. ${NOTE}`,
      proposeTermUpdateSchema,
    ),
    toolDef(
      TERM_RETIRE_TOOL,
      `Propose retiring a term so it is no longer offered for new values, or offering it again. Records that hold it keep it. ${NOTE}`,
      proposeTermRetireSchema,
    ),
  ]
}

async function findList(
  client: DataClient,
  text: string,
): Promise<Lookup<ListRow>> {
  const like = likeValue(text)

  const rows = await client.list<ListRow>(
    'term_lists',
    `?or=(label.ilike.${like},key.ilike.${like})&select=id,key,label,lifecycle&order=label.asc&limit=6`,
  )

  const lower = text.trim().toLowerCase()

  return pick(
    rows,
    text,
    'shared list',
    (row) => `${row.label} (${row.key})`,
    (row) => row.key === lower || row.label.toLowerCase() === lower,
  )
}

async function findTerm(
  client: DataClient,
  listId: string,
  text: string,
): Promise<Lookup<TermRow>> {
  const like = likeValue(text)

  const rows = await client.list<TermRow>(
    'term_list_terms',
    `?term_list_id=eq.${listId}&or=(label.ilike.${like},key.ilike.${like})&select=id,key,label,lifecycle,ontology,iri,ontology_label&order=display_order.asc&limit=6`,
  )

  const lower = text.trim().toLowerCase()

  return pick(
    rows,
    text,
    'term',
    (row) => `${row.label} (${row.key})`,
    (row) =>
      row.key.toLowerCase() === lower || row.label.toLowerCase() === lower,
  )
}

const publicTermText = (
  ontology: string | undefined | null,
  label: string | undefined | null,
  iri: string | undefined | null,
) => (iri ? `${label ?? iri} (${ontology ?? 'public term'})` : 'None')

export async function buildTermListProposal(
  name: TermListProposeToolName,
  args: ToolArguments,
  context: LabToolContext,
): Promise<Outcome> {
  const { client } = context

  const done = (proposal: Omit<AssistantProposal, 'tool'>): Outcome => ({
    ok: true,
    proposal: { tool: name, ...proposal },
  })

  switch (name) {
    case TERM_LIST_CREATE_TOOL: {
      const parsed = parse(proposeTermListCreateSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data

      return done({
        title: input.title,
        summary: input.summary,
        target: input.label,
        deepLink: PAGE,
        changes: [
          {
            label: 'Shared list',
            before: 'New',
            after: `${input.label} (${input.key})`,
          },
        ],
        action: {
          kind: 'term_list.create',
          key: input.key,
          label: input.label,
          description: input.description ?? null,
        },
      })
    }

    case TERM_LIST_FROM_FIELD_TOOL: {
      const parsed = parse(proposeTermListFromFieldSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data

      const fields = await client.list<FieldRow>(
        'record_field_definitions',
        `?kind=eq.${encodeURIComponent(input.model)}&logical_type=eq.category&lifecycle=eq.active&or=(field_name.eq.${encodeURIComponent(input.field)},label.ilike.${likeValue(input.field)})&select=id,kind,field_name,label&limit=6`,
      )

      const field = pick(
        fields,
        input.field,
        'field with choices',
        (row) => `${row.label} (${row.field_name})`,
        (row) => row.field_name === input.field,
      )

      if (!field.ok) return { ok: false, message: field.message }

      const options = await client.count(
        'model_field_options',
        `?definition_id=eq.${field.value.id}`,
      )

      return done({
        title: input.title,
        summary: input.summary,
        target: input.label,
        deepLink: PAGE,
        changes: [
          {
            label: 'Shared list',
            before: 'New',
            after: `${input.label} (${input.key}), ${options} choices from ${field.value.label}`,
          },
        ],
        action: {
          kind: 'term_list.from_field',
          definitionId: field.value.id,
          key: input.key,
          label: input.label,
          description: input.description ?? null,
        },
      })
    }

    case TERM_LIST_UPDATE_TOOL: {
      const parsed = parse(proposeTermListUpdateSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data
      const found = await findList(client, input.list)

      if (!found.ok) return { ok: false, message: found.message }

      if (input.label === undefined && input.description === undefined)
        return { ok: false, message: 'Say what should change about the list.' }

      return done({
        title: input.title,
        summary: input.summary,
        target: found.value.label,
        deepLink: PAGE,
        changes: [
          {
            label: input.label === undefined ? 'Description' : 'Name',
            before: input.label === undefined ? 'None' : found.value.label,
            after: input.label ?? input.description ?? '',
          },
        ],
        action: {
          kind: 'term_list.update',
          listId: found.value.id,
          label: input.label ?? null,
          description: input.description ?? null,
        },
      })
    }

    case TERM_LIST_ARCHIVE_TOOL: {
      const parsed = parse(proposeTermListArchiveSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data
      const found = await findList(client, input.list)

      if (!found.ok) return { ok: false, message: found.message }
      const archived = input.archived ?? true

      return done({
        title: input.title,
        summary: input.summary,
        target: found.value.label,
        deepLink: PAGE,
        changes: [
          {
            label: 'Shared list',
            before:
              found.value.lifecycle === 'archived' ? 'Archived' : 'Active',
            after: archived ? 'Archived' : 'Active',
          },
        ],
        action: {
          kind: 'term_list.archive',
          listId: found.value.id,
          archived,
        },
      })
    }

    case TERM_ADD_TOOL: {
      const parsed = parse(proposeTermAddSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data
      const found = await findList(client, input.list)

      if (!found.ok) return { ok: false, message: found.message }

      if (Boolean(input.ontology) !== Boolean(input.iri))
        return {
          ok: false,
          message:
            'A public term needs both its source (such as ncbitaxon) and its web address.',
        }

      return done({
        title: input.title,
        summary: input.summary,
        target: `${found.value.label}: ${input.label}`,
        deepLink: PAGE,
        changes: [
          {
            label: 'Term',
            before: 'New',
            after: `${input.label} (${input.key})`,
          },
          {
            label: 'Public term',
            before: null,
            after: publicTermText(
              input.ontology,
              input.ontologyLabel,
              input.iri,
            ),
          },
        ],
        action: {
          kind: 'term.add',
          listId: found.value.id,
          key: input.key,
          label: input.label,
          description: input.description ?? null,
          ontology: input.ontology ?? null,
          iri: input.iri ?? null,
          shortForm: input.shortForm ?? null,
          ontologyLabel: input.ontologyLabel ?? null,
        },
      })
    }

    case TERM_UPDATE_TOOL: {
      const parsed = parse(proposeTermUpdateSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data
      const list = await findList(client, input.list)

      if (!list.ok) return { ok: false, message: list.message }
      const found = await findTerm(client, list.value.id, input.term)

      if (!found.ok) return { ok: false, message: found.message }

      if (Boolean(input.ontology) !== Boolean(input.iri))
        return {
          ok: false,
          message:
            'A public term needs both its source (such as ncbitaxon) and its web address.',
        }

      const changes: AssistantProposal['changes'] = []

      if (input.label !== undefined)
        changes.push({
          label: 'Name',
          before: found.value.label,
          after: input.label,
        })

      if (input.description !== undefined)
        changes.push({
          label: 'Description',
          before: null,
          after: input.description,
        })

      if (input.clearOntology)
        changes.push({
          label: 'Public term',
          before: publicTermText(
            found.value.ontology,
            found.value.ontology_label,
            found.value.iri,
          ),
          after: 'None',
        })
      else if (input.iri)
        changes.push({
          label: 'Public term',
          before: publicTermText(
            found.value.ontology,
            found.value.ontology_label,
            found.value.iri,
          ),
          after: publicTermText(input.ontology, input.ontologyLabel, input.iri),
        })

      if (changes.length === 0)
        return { ok: false, message: 'Say what should change about the term.' }

      return done({
        title: input.title,
        summary: input.summary,
        target: `${list.value.label}: ${found.value.label}`,
        deepLink: PAGE,
        changes,
        action: {
          kind: 'term.update',
          termId: found.value.id,
          label: input.label ?? null,
          description: input.description ?? null,
          ontology: input.ontology ?? null,
          iri: input.iri ?? null,
          shortForm: input.shortForm ?? null,
          ontologyLabel: input.ontologyLabel ?? null,
          clearOntology: input.clearOntology ?? false,
        },
      })
    }

    case TERM_RETIRE_TOOL: {
      const parsed = parse(proposeTermRetireSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data
      const list = await findList(client, input.list)

      if (!list.ok) return { ok: false, message: list.message }
      const found = await findTerm(client, list.value.id, input.term)

      if (!found.ok) return { ok: false, message: found.message }
      const retired = input.retired ?? true

      return done({
        title: input.title,
        summary: input.summary,
        target: `${list.value.label}: ${found.value.label}`,
        deepLink: PAGE,
        changes: [
          {
            label: 'Term',
            before: found.value.lifecycle === 'retired' ? 'Retired' : 'Offered',
            after: retired ? 'Retired' : 'Offered',
          },
        ],
        action: { kind: 'term.retire', termId: found.value.id, retired },
      })
    }
  }
}
