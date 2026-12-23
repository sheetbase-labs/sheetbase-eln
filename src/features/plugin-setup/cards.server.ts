import { z } from 'zod'

import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { invalid, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { AssistantProposal } from '#/lib/assistant-proposals'
import {
  listPluginSetups,
  previewPluginSetup,
  setupStateNeedsReview,
} from '#/lib/plugin-setup'
import type { PluginSetupInfo } from '#/lib/plugin-setup'
import { describeSetupPlan, planCounts } from '#/lib/setup-file'

import { previewPluginSetupSchema, proposePluginSetupSchema } from './cards'
import type { PluginSetupAction } from './cards'
import {
  PLUGIN_SETUP_APPLY_TOOL,
  PLUGIN_SETUP_LIST_TOOL,
  PLUGIN_SETUP_PREVIEW_TOOL,
} from './operations'
import type { FeatureProposalOutcome, ToolArguments } from '../define.server'

const NOTE =
  'The person sees a card and presses a button to add it; nothing changes until they do.'

export function pluginSetupReadDefs(): ProviderToolDef[] {
  return [
    toolDef(
      PLUGIN_SETUP_LIST_TOOL,
      'List the installed plugins that bring their own setup (record types, templates, term lists, workflows, pipelines) and whether each one has been looked at: new, reviewed, or changed since the last review. Use it when the person asks what a plugin would add to their lab or which plugins need attention.',
      z.strictObject({}),
    ),
    toolDef(
      PLUGIN_SETUP_PREVIEW_TOOL,
      'Compare one installed plugin’s setup with this lab and say what adding it would create, leave alone or change, item by item. Use it before proposing to add a plugin’s setup. Changes nothing.',
      previewPluginSetupSchema,
    ),
  ]
}

export const isPluginSetupReadTool = (name: string): boolean =>
  name === PLUGIN_SETUP_LIST_TOOL || name === PLUGIN_SETUP_PREVIEW_TOOL

export const isPluginSetupProposalTool = (name: string): boolean =>
  name === PLUGIN_SETUP_APPLY_TOOL

export function pluginSetupProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      PLUGIN_SETUP_APPLY_TOOL,
      `Propose adding the setup an installed plugin brings: record types with their fields, templates, term lists, workflows and pipelines. It creates what the lab lacks and leaves everything that differs alone; nothing is deleted or overwritten. Preview it first with ${PLUGIN_SETUP_PREVIEW_TOOL}. A record type may arrive as a draft that needs approval. ${NOTE}`,
      proposePluginSetupSchema,
    ),
  ]
}

type ReadOutcome = { text: string; isError: boolean }

const DENIED =
  'The plugin setup could not be read. Only owners and admins may manage plugins.'

function findPlugin(
  setups: PluginSetupInfo[],
  ref: string,
): PluginSetupInfo | undefined {
  const wanted = ref.trim().toLowerCase()

  return setups.find(
    (setup) =>
      setup.key.toLowerCase() === wanted ||
      setup.name.toLowerCase() === wanted ||
      setup.extensionId === ref,
  )
}

export async function runPluginSetupReadTool(
  name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<ReadOutcome> {
  try {
    const setups = await listPluginSetups(context.client)

    if (name === PLUGIN_SETUP_LIST_TOOL) {
      return {
        text: JSON.stringify({
          plugins: setups.map((setup) => ({
            plugin: setup.key,
            name: setup.name,
            version: setup.version,
            state: setup.state,
            needsReview: setupStateNeedsReview(setup.state),
            items: setup.items,
            appliedVersion: setup.appliedVersion ?? null,
          })),
          review: 'Settings, Workspace, Plugins',
        }),
        isError: false,
      }
    }

    const parsed = previewPluginSetupSchema.safeParse(args)

    if (!parsed.success) return { text: invalid(parsed.error), isError: true }
    const found = findPlugin(setups, parsed.data.plugin)

    if (!found) {
      return {
        text: `No installed plugin with a setup matches "${parsed.data.plugin}".`,
        isError: true,
      }
    }

    const result = await previewPluginSetup(context.client, found.extensionId)

    if (!result.preview) {
      return { text: 'This plugin brings no setup.', isError: true }
    }

    return {
      text: JSON.stringify({
        plugin: found.key,
        version: found.version,
        state: found.state,
        counts: result.preview.counts,
        items: describeSetupPlan(result.preview),
      }),
      isError: !result.preview.ok,
    }
  } catch {
    return { text: DENIED, isError: true }
  }
}

export async function buildPluginSetupProposal(
  name: string,
  args: ToolArguments,
  context: LabToolContext,
): Promise<FeatureProposalOutcome> {
  if (name !== PLUGIN_SETUP_APPLY_TOOL)
    return { ok: false, message: 'Unknown tool.' }
  const parsed = proposePluginSetupSchema.safeParse(args)

  if (!parsed.success) return { ok: false, message: invalid(parsed.error) }

  try {
    const found = findPlugin(
      await listPluginSetups(context.client),
      parsed.data.plugin,
    )

    if (!found) {
      return {
        ok: false,
        message: `No installed plugin with a setup matches "${parsed.data.plugin}".`,
      }
    }

    const { preview } = await previewPluginSetup(
      context.client,
      found.extensionId,
    )

    if (!preview?.ok) {
      return {
        ok: false,
        message: preview?.problem ?? 'This plugin’s setup could not be read.',
      }
    }

    const counts = planCounts(preview)

    if (counts.create === 0) {
      return {
        ok: false,
        message:
          'Nothing in this plugin’s setup is new to the lab, so there is nothing to add. Say what differs, and that changing existing items is done from Settings, Workspace, Plugins.',
      }
    }

    const action: PluginSetupAction = {
      kind: 'plugin_setup.apply',
      extensionId: found.extensionId,
      name: found.name,
    }

    const proposal: AssistantProposal = {
      tool: PLUGIN_SETUP_APPLY_TOOL,
      title: parsed.data.title,
      summary: parsed.data.summary,
      target: found.name,
      deepLink: '/settings/workspace/plugins',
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
          after: `${counts.conflict + counts.pending + counts.blocked} item(s) that differ or cannot be added; change those from Settings, Workspace, Plugins`,
        },
      ],
      action,
    }

    return { ok: true, proposal }
  } catch {
    return { ok: false, message: DENIED }
  }
}
