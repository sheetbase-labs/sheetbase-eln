import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { likeValue, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { AssistantProposal } from '#/lib/assistant-proposals'
import { parse, pick } from '#/lib/assistant-upkeep.server'
import type { Lookup } from '#/lib/assistant-upkeep.server'
import type { DataClient } from '#/lib/data-client'
import { dataCheckReportSchema, unitSymbol } from '#/lib/data-check'

import {
  DATA_CHECK_PROPOSE_TOOL_NAMES,
  proposeDataCheckDismissSchema,
  proposeDataCheckFixSchema,
  proposeDataCheckRestoreSchema,
  proposeDataCheckUndoSchema,
} from './cards'
import type { DataCheckProposeToolName } from './cards'
import {
  DATA_CHECK_DISMISS_TOOL,
  DATA_CHECK_FIX_TOOL,
  DATA_CHECK_RESTORE_TOOL,
  DATA_CHECK_UNDO_TOOL,
} from './operations'
import type { ToolArguments } from '../define.server'

type Outcome =
  { ok: true; proposal: AssistantProposal } | { ok: false; message: string }

const NOTE =
  'The person sees a card and presses a button to do it; nothing changes until they do.'

const PAGE = '/settings/lab/data-check'

interface FieldRow {
  id: string
  kind: string
  label: string
  description: string | null
  unit: { symbol?: string } | null
}

interface ModelRow {
  key: string
  name: string
}

export function isDataCheckProposalTool(
  name: string,
): name is DataCheckProposeToolName {
  return DATA_CHECK_PROPOSE_TOOL_NAMES.includes(name)
}

export function dataCheckProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      DATA_CHECK_FIX_TOOL,
      `Propose fixing one finding of the data check: set the unit a number field only has in its name, or write what a field means. It only fills in what is empty. Read the data check first to see the findings. For people who may edit the schema. ${NOTE}`,
      proposeDataCheckFixSchema,
    ),
    toolDef(
      DATA_CHECK_UNDO_TOOL,
      `Propose undoing the last fix made to a field from the data check. ${NOTE}`,
      proposeDataCheckUndoSchema,
    ),
    toolDef(
      DATA_CHECK_DISMISS_TOOL,
      `Propose leaving a finding of the data check as it is, for good, because the lab means it that way. ${NOTE}`,
      proposeDataCheckDismissSchema,
    ),
    toolDef(
      DATA_CHECK_RESTORE_TOOL,
      `Propose bringing a dismissed finding of the data check back. ${NOTE}`,
      proposeDataCheckRestoreSchema,
    ),
  ]
}

async function findField(
  client: DataClient,
  modelText: string,
  fieldText: string,
): Promise<Lookup<{ model: ModelRow; field: FieldRow }>> {
  const modelLike = likeValue(modelText)

  const models = await client.list<ModelRow>(
    'record_models',
    `?or=(name.ilike.${modelLike},key.ilike.${modelLike})&select=key,name&order=name.asc&limit=6`,
  )

  const lowerModel = modelText.trim().toLowerCase()

  const model = pick(
    models,
    modelText,
    'record type',
    (row) => `${row.name} (${row.key})`,
    (row) => row.key === lowerModel || row.name.toLowerCase() === lowerModel,
  )

  if (!model.ok) return model

  const fieldLike = likeValue(fieldText)

  const fields = await client.list<FieldRow>(
    'record_field_definitions',
    `?kind=eq.${encodeURIComponent(model.value.key)}&lifecycle=eq.active&or=(label.ilike.${fieldLike},field_name.ilike.${fieldLike})&select=id,kind,label,description,unit&order=display_order.asc&limit=6`,
  )

  const lowerField = fieldText.trim().toLowerCase()

  const field = pick(
    fields,
    fieldText,
    'field',
    (row) => row.label,
    (row) => row.label.toLowerCase() === lowerField,
  )

  return field.ok
    ? { ok: true, value: { model: model.value, field: field.value } }
    : field
}

export async function buildDataCheckProposal(
  name: DataCheckProposeToolName,
  args: ToolArguments,
  context: LabToolContext,
): Promise<Outcome> {
  const { client } = context

  const done = (proposal: Omit<AssistantProposal, 'tool'>): Outcome => ({
    ok: true,
    proposal: { tool: name, ...proposal },
  })

  switch (name) {
    case DATA_CHECK_FIX_TOOL: {
      const parsed = parse(proposeDataCheckFixSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }
      const input = parsed.data

      const report = dataCheckReportSchema.parse(
        await client.rpc('data_check_report', {}),
      )

      const wantedModel = input.model.trim().toLowerCase()
      const wantedField = input.field.trim().toLowerCase()

      const candidates = report.findings.filter(
        (finding) =>
          finding.check === input.check &&
          (finding.model_key === wantedModel ||
            finding.model_name.toLowerCase() === wantedModel) &&
          (finding.field_label.toLowerCase() === wantedField ||
            finding.field_name === wantedField),
      )

      const finding = candidates.at(0)

      if (!finding)
        return {
          ok: false,
          message: `The data check has no such finding for ${input.field} in ${input.model}. It may be fixed already; read the data check to see what is left.`,
        }

      if (finding.draft_version !== null)
        return {
          ok: false,
          message: `That change already waits in draft version ${finding.draft_version} of ${finding.model_name}. It goes live when the draft is published.`,
        }

      const target = `${finding.field_label} · ${finding.model_name}`

      const where = await draftNote(client, finding.model_key)

      if (input.check === 'unit_in_name') {
        const unit = input.value?.trim() || finding.suggestion

        if (!unit)
          return {
            ok: false,
            message: `${target} has no unit in its name. Ask the person which unit to set.`,
          }

        return done({
          title: input.title,
          summary: input.summary,
          target,
          deepLink: PAGE,
          changes: [{ label: 'Unit', before: 'None', after: unit }, ...where],
          action: {
            kind: 'data_check.fix',
            check: 'unit_in_name',
            fieldId: finding.subject_id,
            value: unit,
          },
        })
      }

      if (!input.value?.trim())
        return {
          ok: false,
          message: `Say what ${finding.field_label} means, in a sentence. A starting point: ${finding.suggestion ?? ''}`,
        }

      return done({
        title: input.title,
        summary: input.summary,
        target,
        deepLink: PAGE,
        changes: [
          { label: 'Description', before: 'None', after: input.value.trim() },
          ...where,
        ],
        action: {
          kind: 'data_check.fix',
          check: 'no_description',
          fieldId: finding.subject_id,
          value: input.value.trim(),
        },
      })
    }

    case DATA_CHECK_UNDO_TOOL: {
      const parsed = parse(proposeDataCheckUndoSchema, args)

      if (!parsed.ok) return { ok: false, message: parsed.message }

      const found = await findField(
        client,
        parsed.data.model,
        parsed.data.field,
      )

      if (!found.ok) return { ok: false, message: found.message }

      const { model, field } = found.value

      const fixes = await client.list<StoredFix>(
        'data_check_fixes',
        `?subject_id=eq.${field.id}&undone_at=is.null&select=id,check_key,before,after&order=applied_at.desc&limit=1`,
      )

      const fix = fixes.at(0)

      if (!fix)
        return {
          ok: false,
          message: `No fix from the data check is waiting to be undone on ${field.label}.`,
        }

      return done({
        title: parsed.data.title,
        summary: parsed.data.summary,
        target: `${field.label} · ${model.name}`,
        deepLink: PAGE,
        changes: [
          fix.check_key === 'unit_in_name'
            ? { label: 'Unit', before: describe(fix.after.unit), after: 'None' }
            : {
                label: 'Description',
                before: describe(fix.after.description),
                after: describe(fix.before.description),
              },
        ],
        action: { kind: 'data_check.undo', fixId: fix.id },
      })
    }

    case DATA_CHECK_DISMISS_TOOL:
    case DATA_CHECK_RESTORE_TOOL: {
      const dismissing = name === DATA_CHECK_DISMISS_TOOL

      const parsed = parse(
        dismissing
          ? proposeDataCheckDismissSchema
          : proposeDataCheckRestoreSchema,
        args,
      )

      if (!parsed.ok) return { ok: false, message: parsed.message }

      const found = await findField(
        client,
        parsed.data.model,
        parsed.data.field,
      )

      if (!found.ok) return { ok: false, message: found.message }

      const { model, field } = found.value

      return done({
        title: parsed.data.title,
        summary: parsed.data.summary,
        target: `${field.label} · ${model.name}`,
        deepLink: PAGE,
        changes: [
          {
            label: 'Finding',
            before: dismissing ? 'Shown' : 'Left as it is',
            after: dismissing ? 'Left as it is' : 'Shown',
          },
        ],
        action: {
          kind: dismissing ? 'data_check.dismiss' : 'data_check.restore',
          check: parsed.data.check,
          fieldId: field.id,
        },
      })
    }
  }
}

async function draftNote(
  client: DataClient,
  modelKey: string,
): Promise<{ label: string; before: null; after: string }[]> {
  const made = await client.list<{ key: string }>(
    'record_models',
    `?key=eq.${encodeURIComponent(modelKey)}&select=key&limit=1`,
  )

  return made.length > 0
    ? [
        {
          label: 'Goes live',
          before: null,
          after: 'In a draft of the record type, until it is published',
        },
      ]
    : []
}

type StoredValue = string | { symbol?: string } | null | undefined

interface StoredFix {
  id: string
  check_key: string
  before: { unit?: StoredValue; description?: StoredValue }
  after: { unit?: StoredValue; description?: StoredValue }
}

function describe(value: StoredValue): string {
  return unitSymbol(value) ?? 'None'
}
