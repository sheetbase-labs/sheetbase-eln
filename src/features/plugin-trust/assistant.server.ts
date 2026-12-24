import { z } from 'zod'

import { toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import type { ProviderToolDef } from '#/lib/ai-providers/types'

import { defineAssistantServer } from '../define.server'
import { PLUGIN_TRUST_READ_TOOL } from './operations'

const args = z.strictObject({
  section: z
    .enum(['all', 'signers', 'installed', 'catalogue'])
    .optional()
    .describe('Which part to return. Leave out for all.'),
})

export const assistantServer = defineAssistantServer({
  readDefs: (): ProviderToolDef[] => [
    toolDef(
      PLUGIN_TRUST_READ_TOOL,
      'Say who signed the plugins: the signers this lab trusts, whether each installed plugin is signed, by whom and whether it changed since, and the catalogue of plugins the lab can add with what each adds, its permissions and its signer. Use it when asked whether a plugin can be trusted or what could be added. Changes nothing.',
      args,
    ),
  ],
  isReadTool: (name) => name === PLUGIN_TRUST_READ_TOOL,
  runReadTool: async (_name, given, context: LabToolContext) => {
    const parsed = args.safeParse(given)

    if (!parsed.success)
      return { text: 'Send nothing, or a section name.', isError: true }

    try {
      const { runPluginTrust } = await import('#/lib/mcp/plugin-trust')

      return await runPluginTrust(parsed.data, context)
    } catch {
      return {
        text: 'The plugins’ signatures could not be read.',
        isError: true,
      }
    }
  },
})
