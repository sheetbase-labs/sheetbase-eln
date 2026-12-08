import { z } from 'zod'

import type { Scope } from '../api-credential-scopes'
import type { SessionAuthDeps } from '../request-auth'

export const ELN_IMPORT_MCP_TOOL = 'sheetbase.eln.import'

export const elnImportSchema = z.strictObject({
  projectId: z.string().uuid().describe('The project to import into.'),
  fileRecordId: z
    .string()
    .uuid()
    .describe(
      'The uploaded .eln archive: a file record in the workspace, put there with sheetbase.file.upload (media type application/octet-stream) or the file routes.',
    ),
})

export function elnMcpTools(scopes: readonly Scope[], labOn: boolean) {
  if (
    !labOn ||
    !scopes.includes('projects:write') ||
    !scopes.includes('files:write')
  )
    return []

  return [
    {
      name: ELN_IMPORT_MCP_TOOL,
      description:
        'Import notebooks from another ELN (eLabFTW, RSpace, Chemotion, Sheetbase and others export .eln archives) into a project, as the person the token belongs to. Every experiment arrives as a draft with its text, tags and attached files; signatures and audit history are not carried over. Returns the experiments made and a list of anything left out. Needs a personal token with projects:write and files:write, and the workspace setting "Agents can act in the lab".',
      inputSchema: z.toJSONSchema(elnImportSchema, { io: 'input' }),
      annotations: {
        title: 'Import notebooks from another ELN',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
  ]
}

export interface ElnToolContext {
  workspaceId: string
  userId: string
  credentialId: string
  token: string
}

function depsFor(context: ElnToolContext): SessionAuthDeps {
  return {
    getSession: () =>
      Promise.resolve({
        user: { id: context.userId },
        session: { id: context.credentialId },
      }),
    getWorkspaceForUser: () => Promise.resolve({ id: context.workspaceId }),
    mintToken: () => Promise.resolve(context.token),
  }
}

type Outcome = { ok: true; value: unknown } | { ok: false; message: string }

export async function runElnImport(
  args: z.core.util.JSONType | undefined,
  context: ElnToolContext,
): Promise<Outcome> {
  const parsed = elnImportSchema.safeParse(args)

  if (!parsed.success)
    return {
      ok: false,
      message: 'The arguments do not match the ELN import schema.',
    }

  const { handleElnImport } = await import('../eln/routes')

  const response = await handleElnImport(
    new Request(
      `http://sheetbase.internal/api/import/eln?projectId=${parsed.data.projectId}&fileRecordId=${parsed.data.fileRecordId}`,
      { method: 'POST' },
    ),
    depsFor(context),
  )

  const body: unknown = await response.json().catch(() => null)

  if (response.ok) return { ok: true, value: body }

  const failure = z
    .object({ error: z.object({ message: z.string() }) })
    .safeParse(body)

  return {
    ok: false,
    message: failure.success
      ? failure.data.error.message
      : `The import route answered ${response.status}.`,
  }
}
