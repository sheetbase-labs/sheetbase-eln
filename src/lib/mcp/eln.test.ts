import { describe, expect, it } from 'vitest'

import { ELN_IMPORT_MCP_TOOL, elnMcpTools, runElnImport } from './eln'

const context = {
  workspaceId: 'ws',
  userId: 'u1',
  credentialId: 'c1',
  token: 't',
}

describe('the ELN import MCP tool', () => {
  it('is offered only with the lab flag and both write scopes', () => {
    expect(elnMcpTools(['projects:write', 'files:write'], true)).toHaveLength(1)
    expect(elnMcpTools(['projects:write', 'files:write'], true)[0].name).toBe(
      ELN_IMPORT_MCP_TOOL,
    )
    expect(elnMcpTools(['projects:write', 'files:write'], false)).toEqual([])
    expect(elnMcpTools(['projects:write'], true)).toEqual([])
    expect(elnMcpTools(['files:write'], true)).toEqual([])
  })

  it('refuses arguments that are not a project and a file', async () => {
    const outcome = await runElnImport({ projectId: 'nope' }, context)

    expect(outcome).toEqual({
      ok: false,
      message: 'The arguments do not match the ELN import schema.',
    })
  })
})
