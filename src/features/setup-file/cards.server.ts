import { z } from 'zod'

import type { JsonObject } from '#/lib/workspace-admin'
import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { findAttachment } from '#/lib/assistant-attachments'
import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { AssistantProposal } from '#/lib/assistant-proposals'
import {
  describeSetupPlan,
  labSetupPreviewSchema,
  parseSetupText,
  planCounts,
} from '#/lib/setup-file'

import {
  previewLabSetupSchema,
  proposeLabSetupImportSchema,
  proposeLabSetupSubmitSchema,
} from './cards'
import type { LabSetupAction } from './cards'
import {
  LAB_SETUP_EXPORT_TOOL,
  LAB_SETUP_IMPORT_TOOL,
  LAB_SETUP_PREVIEW_TOOL,
  LAB_SETUP_SUBMIT_TOOL,
} from './operations'
import type { FeatureProposalOutcome, ToolArguments } from '../define.server'

const NOTE =
  'The person sees a card and presses a button to import; nothing changes until they do.'

const exportSchema = z.strictObject({
  sections: z
    .array(
      z.enum([
        'termLists',
        'sheetLayouts',
        'recordTypes',
        'workflows',
        'templates',
        'pipelines',
      ]),
    )
    .optional()
    .describe('Only these sections. All of them when left out.'),
})

export function labSetupReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      LAB_SETUP_EXPORT_TOOL,
      'Say what the lab has set up that can travel as a setup file: how many term lists, sheet layouts, record types, workflows, templates and pipelines, with their names. The file itself is downloaded from Settings, Setup file. Use it when the person asks what they could copy to another lab or keep as a backup of their setup.',
      exportSchema,
    ),
    toolDef(
      LAB_SETUP_PREVIEW_TOOL,
      'Compare a setup file the person attached with this lab and say what importing it would add, leave alone or change, item by item. Use it before proposing an import, or when the person asks what is in the file. Changes nothing.',
      previewLabSetupSchema,
    ),
  ]
}

export const isLabSetupReadTool = (name: string): boolean =>
  name === LAB_SETUP_EXPORT_TOOL || name === LAB_SETUP_PREVIEW_TOOL

export const isLabSetupProposalTool = (name: string): boolean =>
  name === LAB_SETUP_IMPORT_TOOL || name === LAB_SETUP_SUBMIT_TOOL

export function labSetupProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      LAB_SETUP_IMPORT_TOOL,
      `Propose importing a lab setup file the person attached: shared term lists, record types with their fields, sheet layouts, workflows, notebook templates and pipelines. It creates what the lab lacks and leaves everything that differs alone; nothing is deleted or overwritten. Preview the file first with sheetbase.setup.preview. A record type may arrive as a draft that needs approval. ${NOTE}`,
      proposeLabSetupImportSchema,
    ),
    toolDef(
      LAB_SETUP_SUBMIT_TOOL,
      `Propose sending every record type draft that a setup import left waiting to the owners and reviewers for approval, in one step. Use it after an import that said some record types arrived as drafts. Deciding and publishing stay with the approvers. ${NOTE}`,
      proposeLabSetupSubmitSchema,
    ),
  ]
}

type ReadOutcome = { text: string; isError: boolean }

function attachedSetup(
  context: LabToolContext,
  ref: string,
): { ok: true; setup: JsonObject } | { ok: false; message: string } {
  const files = context.attachments ?? []
  const file = findAttachment(files, ref)

  if (!file) {
    return {
      ok: false,
      message:
        files.length === 0
          ? 'No files are attached to this chat. Ask the person to attach the setup file.'
          : `No attached file matches "${ref}".`,
    }
  }

  if (file.truncated) {
    return {
      ok: false,
      message:
        'That file is too large to read in the chat. Import it from Settings, Setup file.',
    }
  }

  return parseSetupText(file.text)
}

export async function runLabSetupReadTool(
  name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<ReadOutcome> {
  try {
    if (name === LAB_SETUP_EXPORT_TOOL) {
      const parsed = exportSchema.safeParse(args)

      if (!parsed.success) return { text: invalid(parsed.error), isError: true }

      // SAFETY: the function returns the setup file object (see setup-file-api.md).
      const setup = (await context.client.rpc('export_lab_setup', {
        p_sections: parsed.data.sections ?? null,
      })) as { contents?: Record<string, { key: string; name?: string }[]> }

      const summary = Object.fromEntries(
        Object.entries(setup.contents ?? {}).map(([section, items]) => [
          section,
          items.map((item) => item.name ?? item.key),
        ]),
      )

      return {
        text: JSON.stringify({
          items: summary,
          download: 'Settings, Setup file, Export',
        }),
        isError: false,
      }
    }

    const parsed = previewLabSetupSchema.safeParse(args)

    if (!parsed.success) return { text: invalid(parsed.error), isError: true }
    const setup = attachedSetup(context, parsed.data.file)

    if (!setup.ok) return { text: setup.message, isError: true }

    const preview = labSetupPreviewSchema.parse(
      await context.client.rpc('preview_lab_setup_import', {
        p_setup: setup.setup,
      }),
    )

    return {
      text: JSON.stringify({
        ok: preview.ok,
        problem: preview.problem,
        counts: preview.counts,
        items: describeSetupPlan(preview),
      }),
      isError: !preview.ok,
    }
  } catch {
    return {
      text: 'The setup could not be read. Only owners and admins may export or import it.',
      isError: true,
    }
  }
}

export async function buildLabSetupProposal(
  name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<FeatureProposalOutcome> {
  if (name === LAB_SETUP_SUBMIT_TOOL) {
    const submit = proposeLabSetupSubmitSchema.safeParse(args)

    if (!submit.success) return { ok: false, message: invalid(submit.error) }

    return {
      ok: true,
      proposal: {
        tool: LAB_SETUP_SUBMIT_TOOL,
        title: submit.data.title,
        summary: submit.data.summary,
        target: 'Imported record types',
        deepLink: '/settings/models',
        changes: [
          {
            label: 'Asks',
            before: null,
            after:
              'owners and reviewers to approve every record type draft an import left waiting',
          },
        ],
        action: { kind: 'lab_setup.submit' } satisfies LabSetupAction,
      },
    }
  }

  if (name !== LAB_SETUP_IMPORT_TOOL)
    return { ok: false, message: 'Unknown tool.' }
  const parsed = proposeLabSetupImportSchema.safeParse(args)

  if (!parsed.success) return { ok: false, message: invalid(parsed.error) }
  const setup = attachedSetup(context, parsed.data.file)

  if (!setup.ok) return { ok: false, message: setup.message }

  try {
    const preview = labSetupPreviewSchema.parse(
      await context.client.rpc('preview_lab_setup_import', {
        p_setup: setup.setup,
      }),
    )

    if (!preview.ok) {
      return {
        ok: false,
        message: preview.problem ?? 'This is not a setup file.',
      }
    }

    const counts = planCounts(preview)

    if (counts.create === 0) {
      return {
        ok: false,
        message:
          'Nothing in the file is new to this lab, so there is nothing to import. Say what differs, and that changing existing items is done from Settings, Setup file.',
      }
    }

    const action: LabSetupAction = {
      kind: 'lab_setup.import',
      setup: setup.setup,
    }

    const proposal: AssistantProposal = {
      tool: LAB_SETUP_IMPORT_TOOL,
      title: parsed.data.title,
      summary: parsed.data.summary,
      target: 'Lab setup',
      deepLink: '/settings/lab/setup-file',
      changes: [
        {
          label: 'Adds',
          before: null,
          after: `${counts.create} item(s) this lab does not have`,
        },
        {
          label: 'Already the same',
          before: null,
          after: `${counts.same} item(s)`,
        },
        {
          label: 'Left alone',
          before: null,
          after: `${counts.conflict + counts.pending + counts.blocked} item(s) that differ or cannot be added; change those from Settings, Setup file`,
        },
      ],
      action,
    }

    return { ok: true, proposal }
  } catch {
    return {
      ok: false,
      message:
        'The setup file could not be compared. Only owners and admins may import it.',
    }
  }
}
