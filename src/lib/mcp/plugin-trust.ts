import { z } from 'zod'

import type { DataClient } from '../data-client'

export const PLUGIN_TRUST_TOOL = 'sheetbase.plugin.trust'

export const pluginTrustSchema = z.strictObject({
  section: z
    .enum(['all', 'signers', 'installed', 'catalogue'])
    .nullish()
    .describe(
      'Which part to return: the signers this lab trusts, the installed plugins’ signatures, or the catalogue. Default all.',
    ),
})

export function pluginTrustMcpTool() {
  return {
    name: PLUGIN_TRUST_TOOL,
    description:
      'Who signed the plugins. Returns the signers this lab trusts, each installed plugin’s signature as it stands now (unsigned, verified with the signer’s name, signed by a key the lab no longer trusts, or changed since it was signed), and the catalogue of plugins the lab can add with what each adds, its permissions and its signer. Changes nothing.',
    inputSchema: z.toJSONSchema(pluginTrustSchema, { io: 'input' }),
    annotations: {
      title: 'See who signed the plugins',
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  }
}

export async function runPluginTrust(
  args: z.core.util.JSONType | undefined,
  context: { client: DataClient; workspaceId: string },
): Promise<{ text: string; isError: boolean }> {
  const parsed = pluginTrustSchema.safeParse(args ?? {})

  if (!parsed.success)
    return { text: 'Send nothing, or a section name.', isError: true }

  const { pluginTrustReport } = await import('../extensions/trust.server')
  const report = await pluginTrustReport(context.client, context.workspaceId)
  const section = parsed.data.section ?? 'all'

  const answer =
    section === 'signers'
      ? { signers: report.signers }
      : section === 'installed'
        ? { installed: report.installed }
        : section === 'catalogue'
          ? { catalogue: report.catalogue }
          : report

  return { text: JSON.stringify(answer), isError: false }
}
