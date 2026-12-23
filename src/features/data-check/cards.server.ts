import { z } from 'zod'

import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { AssistantProposal } from '#/lib/assistant-proposals'
import { parse } from '#/lib/assistant-upkeep.server'
import type { DataClient } from '#/lib/data-client'
import type { JsonValue } from '#/lib/workspace-admin'
import { dataCheckReportSchema } from '#/lib/data-check'
import type { DataCheckRecentFix } from '#/lib/data-check'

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

function matches(
  row: {
    model_key: string
    model_name: string
    field_label: string
    field_name?: string
  },
  modelText: string,
  fieldText: string,
): boolean {
  const model = modelText.trim().toLowerCase()
  const field = fieldText.trim().toLowerCase()

  return (
    (row.model_key.toLowerCase() === model ||
      row.model_name.toLowerCase() === model) &&
    (row.field_label.toLowerCase() === field || row.field_name === field)
  )
}

async function readReport(client: DataClient) {
  return dataCheckReportSchema.parse(await client.rpc('data_check_report', {}))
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

      const report = await readReport(client)

      const candidates = report.findings.filter(
        (finding) =>
          finding.check === input.check &&
          matches(finding, input.model, input.field),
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

      const where = draftNote(finding)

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

      if (input.check === 'text_should_link') {
        const link = input.value?.trim() || finding.suggestion

        if (!link)
          return {
            ok: false,
            message: `${target} does not name a record type. Ask the person which one to link to.`,
          }

        return done({
          title: input.title,
          summary: input.summary,
          target,
          deepLink: PAGE,
          changes: [
            {
              label: 'New link field',
              before: 'None',
              after: `${finding.field_label} link, to ${link}`,
            },
            {
              label: 'Existing text',
              before: 'Kept as it is',
              after: 'Kept as it is',
            },
            ...where,
          ],
          action: {
            kind: 'data_check.fix',
            check: 'text_should_link',
            fieldId: finding.subject_id,
            value: link,
          },
        })
      }

      if (input.check === 'share_choices') {
        const topic = finding.suggestion ?? 'choices'
        const isText = finding.field_type === 'text'

        return done({
          title: input.title,
          summary: input.summary,
          target,
          deepLink: PAGE,
          changes: [
            {
              label: 'Shared list',
              before: 'None',
              after: isText
                ? `A ${topic} list from the values already typed, with a choice field using it beside ${finding.field_label}`
                : `A ${topic} list made from the choices of ${finding.field_label}`,
            },
            {
              label: 'Existing values',
              before: 'Kept as they are',
              after: 'Kept as they are',
            },
            ...where,
          ],
          action: {
            kind: 'data_check.fix',
            check: 'share_choices',
            fieldId: finding.subject_id,
            value: null,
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

      const report = await readReport(client)

      const fix = report.recent_fixes.find((row) =>
        matches(row, parsed.data.model, parsed.data.field),
      )

      if (!fix)
        return {
          ok: false,
          message: `No fix from the data check is waiting to be undone on ${parsed.data.field}.`,
        }

      return done({
        title: parsed.data.title,
        summary: parsed.data.summary,
        target: `${fix.field_label} · ${fix.model_name}`,
        deepLink: PAGE,
        changes: [undoChange(fix)],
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

      const report = await readReport(client)

      const finding = report.findings.find(
        (row) =>
          row.check === parsed.data.check &&
          row.dismissed === !dismissing &&
          matches(row, parsed.data.model, parsed.data.field),
      )

      if (!finding)
        return {
          ok: false,
          message: `The data check has no ${dismissing ? 'open' : 'dismissed'} finding for ${parsed.data.field} in ${parsed.data.model}.`,
        }

      return done({
        title: parsed.data.title,
        summary: parsed.data.summary,
        target: `${finding.field_label} · ${finding.model_name}`,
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
          fieldId: finding.subject_id,
        },
      })
    }
  }
}

function draftNote(finding: {
  goes_to_draft: boolean
  subject_kind: string
}): { label: string; before: null; after: string }[] {
  return finding.goes_to_draft
    ? [
        {
          label: 'Goes live',
          before: null,
          after:
            finding.subject_kind === 'dataset_column'
              ? 'In a draft of the dataset schema, until it is published'
              : 'In a draft of the record type, until it is published',
        },
      ]
    : []
}

const storedSchema = z.union([
  z.string(),
  z
    .object({
      symbol: z.string().optional(),
      storageUnit: z.string().optional(),
    })
    .transform((unit) => unit.symbol ?? unit.storageUnit ?? ''),
])

function describe(value: JsonValue | undefined): string {
  const parsed = storedSchema.safeParse(value)

  return (parsed.success && parsed.data) || 'None'
}

function undoChange(
  fix: DataCheckRecentFix,
): AssistantProposal['changes'][number] {
  if (fix.check === 'text_should_link')
    return { label: 'Link field', before: 'Added', after: 'Taken out again' }

  if (fix.check === 'share_choices')
    return {
      label: 'Shared list',
      before: 'In use',
      after: 'No longer used by the field',
    }

  if (fix.check === 'unit_in_name')
    return {
      label: 'Unit',
      before: describe(fix.after.unit ?? fix.after.quantity),
      after: 'None',
    }

  return {
    label: 'Description',
    before: describe(fix.after.description),
    after: 'None',
  }
}
