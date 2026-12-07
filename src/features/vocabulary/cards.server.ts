import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { likeValue, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { AssistantProposal } from '#/lib/assistant-proposals'
import { parse, pick } from '#/lib/assistant-upkeep.server'
import type { Lookup } from '#/lib/assistant-upkeep.server'
import type { DataClient } from '#/lib/data-client'

import {
  STORAGE_TYPE_CREATE_TOOL,
  STORAGE_TYPE_DELETE_TOOL,
  STORAGE_TYPE_RENAME_TOOL,
  UNIT_CREATE_TOOL,
  UNIT_DELETE_TOOL,
  UNIT_UPDATE_TOOL,
  VOCABULARY_PROPOSE_TOOL_NAMES,
  proposeStorageTypeCreateSchema,
  proposeStorageTypeDeleteSchema,
  proposeStorageTypeRenameSchema,
  proposeUnitCreateSchema,
  proposeUnitDeleteSchema,
  proposeUnitUpdateSchema,
} from './cards'
import type { VocabularyAction, VocabularyProposeToolName } from './cards'
import type { ToolArguments } from '../define.server'

type Outcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

const NOTE =
  'The person sees a card and presses a button to do it; nothing changes until they do.'

const UNITS_PAGE = '/settings/units'
const STORAGE_PAGE = '/settings/storage'

interface UnitRow {
  id: string
  symbol: string
  dimension: string
  factor: number
  aliases: string[]
}

interface TypeRow {
  id: string
  key: string
  label: string
}

export function isVocabularyProposalTool(
  name: string,
): name is VocabularyProposeToolName {
  return VOCABULARY_PROPOSE_TOOL_NAMES.includes(name)
}

export function vocabularyProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      UNIT_CREATE_TOOL,
      `Propose adding a unit the built-in table lacks, such as a vial or a plate, in a kind (mass, volume, count …) with a factor to that kind's base unit. For people who may edit the schema. ${NOTE}`,
      proposeUnitCreateSchema,
    ),
    toolDef(
      UNIT_UPDATE_TOOL,
      `Propose changing a unit the workspace added: its symbol, spellings, kind or factor. Leave out what stays. ${NOTE}`,
      proposeUnitUpdateSchema,
    ),
    toolDef(
      UNIT_DELETE_TOOL,
      `Propose deleting a unit the workspace added. Values stored in it keep their text and stop converting. ${NOTE}`,
      proposeUnitDeleteSchema,
    ),
    toolDef(
      STORAGE_TYPE_CREATE_TOOL,
      `Propose adding a kind of storage unit beyond the built-in freezer, fridge, cryo, incubator, ambient, dewar and cabinet. ${NOTE}`,
      proposeStorageTypeCreateSchema,
    ),
    toolDef(
      STORAGE_TYPE_RENAME_TOOL,
      `Propose renaming a kind of storage unit the workspace added. ${NOTE}`,
      proposeStorageTypeRenameSchema,
    ),
    toolDef(
      STORAGE_TYPE_DELETE_TOOL,
      `Propose deleting a kind of storage unit the workspace added. It is refused while storage units still use it. ${NOTE}`,
      proposeStorageTypeDeleteSchema,
    ),
  ]
}

async function findUnit(
  client: DataClient,
  text: string,
): Promise<Lookup<UnitRow>> {
  const rows = await client.list<UnitRow>(
    'workspace_units',
    `?symbol=ilike.${likeValue(text)}&select=id,symbol,dimension,factor,aliases&order=symbol.asc&limit=6`,
  )

  return pick(
    rows,
    text,
    'unit',
    (row) => row.symbol,
    (row) => row.symbol.toLowerCase() === text.trim().toLowerCase(),
  )
}

async function findType(
  client: DataClient,
  text: string,
): Promise<Lookup<TypeRow>> {
  const like = likeValue(text)

  const rows = await client.list<TypeRow>(
    'storage_unit_types',
    `?or=(label.ilike.${like},key.ilike.${like})&select=id,key,label&order=label.asc&limit=6`,
  )

  const lower = text.trim().toLowerCase()

  return pick(
    rows,
    text,
    'storage unit type',
    (row) => `${row.label} (${row.key})`,
    (row) => row.key === lower || row.label.toLowerCase() === lower,
  )
}

const describeUnit = (row: UnitRow) =>
  `${row.symbol}, ${row.dimension}, factor ${row.factor}`

export async function buildVocabularyProposal(
  name: VocabularyProposeToolName,
  args: ToolArguments,
  context: LabToolContext,
): Promise<Outcome> {
  const { client } = context

  const done = (
    proposal: Omit<AssistantProposal, 'tool'>,
  ): Outcome => ({ ok: true, proposal: { tool: name, ...proposal } })

  switch (name) {
    case UNIT_CREATE_TOOL: {
      const parsed = parse(proposeUnitCreateSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data

      return done({
        title: input.title,
        summary: input.summary,
        target: input.symbol,
        deepLink: UNITS_PAGE,
        changes: [
          {
            label: 'Unit',
            before: 'New',
            after: `${input.symbol}, ${input.dimension}, factor ${input.factor}`,
          },
        ],
        action: {
          kind: 'unit.create',
          symbol: input.symbol,
          dimension: input.dimension,
          factor: input.factor,
          aliases: input.aliases ?? [],
        },
      })
    }

    case UNIT_UPDATE_TOOL: {
      const parsed = parse(proposeUnitUpdateSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data
      const found = await findUnit(client, input.unit)

      if (!found.ok) return { ok: false, message: found.message }
      const fields: Record<string, string | number | string[]> = {}

      if (input.symbol) fields.p_symbol = input.symbol
      if (input.dimension) fields.p_dimension = input.dimension
      if (input.factor) fields.p_factor = input.factor
      if (input.aliases) fields.p_aliases = input.aliases
      if (Object.keys(fields).length === 0)
        return { ok: false, message: 'Say what should change about the unit.' }

      return done({
        title: input.title,
        summary: input.summary,
        target: found.value.symbol,
        deepLink: UNITS_PAGE,
        changes: [
          {
            label: 'Unit',
            before: describeUnit(found.value),
            after: describeUnit({
              ...found.value,
              symbol: input.symbol ?? found.value.symbol,
              dimension: input.dimension ?? found.value.dimension,
              factor: input.factor ?? found.value.factor,
            }),
          },
        ],
        action: { kind: 'unit.update', unitId: found.value.id, fields },
      })
    }

    case UNIT_DELETE_TOOL: {
      const parsed = parse(proposeUnitDeleteSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const found = await findUnit(client, parsed.data.unit)

      if (!found.ok) return { ok: false, message: found.message }

      return done({
        title: parsed.data.title,
        summary: parsed.data.summary,
        target: found.value.symbol,
        deepLink: UNITS_PAGE,
        changes: [
          {
            label: 'Unit',
            before: describeUnit(found.value),
            after: 'Deleted',
          },
        ],
        action: { kind: 'unit.delete', unitId: found.value.id },
      })
    }

    case STORAGE_TYPE_CREATE_TOOL: {
      const parsed = parse(proposeStorageTypeCreateSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data

      return done({
        title: input.title,
        summary: input.summary,
        target: input.label,
        deepLink: STORAGE_PAGE,
        changes: [
          {
            label: 'Storage unit type',
            before: 'New',
            after: `${input.label} (${input.key})`,
          },
        ],
        action: {
          kind: 'storage_unit_type.create',
          key: input.key,
          label: input.label,
        },
      })
    }

    case STORAGE_TYPE_RENAME_TOOL: {
      const parsed = parse(proposeStorageTypeRenameSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const found = await findType(client, parsed.data.type)

      if (!found.ok) return { ok: false, message: found.message }

      return done({
        title: parsed.data.title,
        summary: parsed.data.summary,
        target: found.value.label,
        deepLink: STORAGE_PAGE,
        changes: [
          {
            label: 'Name',
            before: found.value.label,
            after: parsed.data.label,
          },
        ],
        action: {
          kind: 'storage_unit_type.rename',
          typeId: found.value.id,
          label: parsed.data.label,
        },
      })
    }

    case STORAGE_TYPE_DELETE_TOOL: {
      const parsed = parse(proposeStorageTypeDeleteSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const found = await findType(client, parsed.data.type)

      if (!found.ok) return { ok: false, message: found.message }

      return done({
        title: parsed.data.title,
        summary: parsed.data.summary,
        target: found.value.label,
        deepLink: STORAGE_PAGE,
        changes: [
          {
            label: 'Storage unit type',
            before: `${found.value.label} (${found.value.key})`,
            after: 'Deleted',
          },
        ],
        action: { kind: 'storage_unit_type.delete', typeId: found.value.id },
      })
    }
  }
}
