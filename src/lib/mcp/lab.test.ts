import { describe, expect, it, vi } from 'vitest'
import type { Mock } from 'vitest'
import { z } from 'zod'

import type { DataClient } from '../data-client'
import type { AiFeatureFlags } from '../ai-feature-flags'
import { LAB_RPCS } from '../lab-api-surface'
import { handleMcpMessage } from './handler'
import type { McpContext } from './handler'
import { LAB_ACT_TOOL_NAME } from './lab'
import { testClient } from './test-transport'

const ORDER_ID = '33333333-3333-4333-8333-333333333333'

const flags: AiFeatureFlags = {
  assistant: true,
  mcp_read: true,
  mcp_draft: true,
  mcp_workflow: true,
  mcp_admin_read: true,
  mcp_admin_propose: true,
  mcp_lab: true,
}

function client(
  rpc: Mock<DataClient['rpc']> = vi
    .fn<DataClient['rpc']>()
    .mockResolvedValue({ id: ORDER_ID }),
  list: Mock<DataClient['list']> = vi
    .fn<DataClient['list']>()
    .mockResolvedValue([]),
): DataClient {
  return testClient({ rpc, list })
}

function ctx(overrides: Partial<McpContext> = {}): McpContext {
  return {
    workspaceId: '11111111-1111-4111-8111-111111111111',
    actor: { kind: 'user', id: 'user-1' },
    scopes: ['lab:write', 'lab:read'],
    flags,
    client: client(),
    credentialId: 'credential-1',
    ...overrides,
  }
}

async function call(args: { [name: string]: z.JSONType }, context: McpContext) {
  const response = await handleMcpMessage(
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: LAB_ACT_TOOL_NAME, arguments: args },
    },
    context,
  )

  return z
    .object({
      result: z.object({
        isError: z.boolean().optional(),
        content: z.array(z.object({ text: z.string() })),
      }),
    })
    .parse(response).result
}

async function toolNames(context: McpContext): Promise<string[]> {
  const response = await handleMcpMessage(
    { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
    context,
  )

  return z
    .object({
      result: z.object({ tools: z.array(z.object({ name: z.string() })) }),
    })
    .parse(response)
    .result.tools.map((tool) => tool.name)
}

describe('MCP lab actions', () => {
  it('is offered to a personal token with a lab scope and the workspace flag', async () => {
    expect(await toolNames(ctx())).toContain(LAB_ACT_TOOL_NAME)
  })

  it('is hidden without the flag, a lab scope or a person', async () => {
    expect(
      await toolNames(ctx({ flags: { ...flags, mcp_lab: false } })),
    ).not.toContain(LAB_ACT_TOOL_NAME)
    expect(await toolNames(ctx({ scopes: ['projects:read'] }))).not.toContain(
      LAB_ACT_TOOL_NAME,
    )
    expect(
      await toolNames(
        ctx({ actor: { kind: 'service_credential', id: 'svc' } }),
      ),
    ).not.toContain(LAB_ACT_TOOL_NAME)
  })

  function guarded(
    status: 'pending' | 'approved' | 'refused',
    reply: z.JSONType = { id: ORDER_ID },
  ) {
    return vi.fn<DataClient['rpc']>().mockImplementation(async (name) => {
      if (name === 'request_agent_action') {
        return {
          id: 'request-1',
          status,
          level: status === 'approved' ? 'auto' : 'ask',
        }
      }

      if (name === 'finish_agent_action') return { id: 'request-1' }

      return reply
    })
  }

  it('runs an Auto action with validated arguments and records the outcome', async () => {
    const rpc = guarded('approved')

    const result = await call(
      {
        action: 'cancel_reagent_order',
        arguments: { p_order_id: ORDER_ID, p_reason: 'duplicate' },
      },
      ctx({ client: client(rpc) }),
    )

    expect(result.isError).toBeUndefined()
    expect(rpc).toHaveBeenCalledWith('cancel_reagent_order', {
      p_order_id: ORDER_ID,
      p_reason: 'duplicate',
    })
    expect(rpc).toHaveBeenCalledWith(
      'finish_agent_action',
      expect.objectContaining({ p_request_id: 'request-1', p_ok: true }),
    )
  })

  it('offers the core actions under the scope the API already asks for', async () => {
    const rpc = guarded('approved')

    const refused = await call(
      {
        action: 'archive_record',
        arguments: { p_record_id: ORDER_ID, p_expected_metadata_version: 1 },
      },
      ctx({ client: client(rpc) }),
    )

    expect(refused.isError).toBe(true)
    expect(refused.content[0].text).toContain('projects:write')

    const archived = await call(
      {
        action: 'archive_record',
        arguments: { p_record_id: ORDER_ID, p_expected_metadata_version: 1 },
      },
      ctx({ client: client(rpc), scopes: ['projects:write'] }),
    )

    expect(archived.isError).toBeUndefined()
    expect(rpc).toHaveBeenCalledWith('archive_record', {
      p_record_id: ORDER_ID,
      p_expected_metadata_version: 1,
    })

    expect(await toolNames(ctx({ scopes: ['projects:write'] }))).toContain(
      LAB_ACT_TOOL_NAME,
    )
  })

  it('asks a person before it deletes sheet rows, and needs sheets:write', async () => {
    const rpc = guarded('pending')

    const request = {
      action: 'delete_sheet_rows',
      arguments: {
        p_instance_id: ORDER_ID,
        p_expected_revision: 4,
        p_row_keys: [ORDER_ID],
      },
    }

    const refused = await call(request, ctx({ client: client(rpc) }))
    expect(refused.content[0].text).toContain('sheets:write')

    const waiting = await call(
      request,
      ctx({ client: client(rpc), scopes: ['sheets:write'] }),
    )

    expect(waiting.content[0].text).toContain('waiting for a person')
    expect(rpc).toHaveBeenCalledWith(
      'request_agent_action',
      expect.objectContaining({ p_action_key: 'delete_sheet_rows' }),
    )
    expect(rpc).not.toHaveBeenCalledWith('delete_sheet_rows', expect.anything())
  })

  it('saves sheet rows when the workspace lets agents', async () => {
    const rpc = guarded('approved')

    const args = {
      p_instance_id: ORDER_ID,
      p_expected_revision: 4,
      p_cells: [{ rowKey: ORDER_ID, fieldId: ORDER_ID, value: 'B2' }],
    }

    await call(
      { action: 'save_sheet_rows', arguments: args },
      ctx({ client: client(rpc), scopes: ['sheets:write'] }),
    )

    expect(rpc).toHaveBeenCalledWith('save_sheet_rows', args)
  })

  it('never returns or stores a webhook signing secret', async () => {
    const rpc = guarded('approved', {
      subscription: { id: ORDER_ID },
      signing_secret: 'whsec_secret',
    })

    const result = await call(
      {
        action: 'create_webhook_subscription',
        arguments: {
          p_workspace_id: ORDER_ID,
          p_key: 'sink',
          p_url: 'https://example.test/hook',
        },
      },
      ctx({ client: client(rpc), scopes: ['webhooks:write'] }),
    )

    expect(result.isError).toBeUndefined()
    expect(result.content[0].text).not.toContain('whsec_secret')
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('whsec_secret')
  })

  it('starts a pipeline run through the permission step, needing pipelines:write', async () => {
    const rpc = guarded('pending')

    const result = await call(
      { action: 'run_pipeline', arguments: { p_pipeline_key: 'scale_values' } },
      ctx({ client: client(rpc), scopes: ['pipelines:write'] }),
    )

    expect(result.isError).toBeUndefined()
    expect(result.content[0].text).toContain('waiting_for_approval')
    expect(rpc).not.toHaveBeenCalledWith('run_pipeline', expect.anything())
  })

  it('leaves an Ask action waiting for a person and does not run it', async () => {
    const rpc = guarded('pending')

    const result = await call(
      { action: 'cancel_reagent_order', arguments: { p_order_id: ORDER_ID } },
      ctx({ client: client(rpc) }),
    )

    expect(result.isError).toBeUndefined()
    expect(result.content[0].text).toContain('waiting_for_approval')
    expect(result.content[0].text).toContain('request-1')
    expect(rpc).not.toHaveBeenCalledWith(
      'cancel_reagent_order',
      expect.anything(),
    )
  })

  it('refuses a Never action and does not run it', async () => {
    const rpc = guarded('refused')

    const result = await call(
      { action: 'cancel_reagent_order', arguments: { p_order_id: ORDER_ID } },
      ctx({ client: client(rpc) }),
    )

    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('switched off')
    expect(rpc).not.toHaveBeenCalledWith(
      'cancel_reagent_order',
      expect.anything(),
    )
  })

  it('does not ask twice for the same request while it is waiting', async () => {
    const rpc = guarded('pending')

    const list = vi.fn<DataClient['list']>().mockResolvedValue([
      {
        id: 'request-0',
        status: 'pending',
        level: 'ask',
        arguments: { p_order_id: ORDER_ID },
      },
    ])

    const waiting = client(rpc, list)

    const result = await call(
      { action: 'cancel_reagent_order', arguments: { p_order_id: ORDER_ID } },
      ctx({ client: waiting }),
    )

    expect(result.content[0].text).toContain('request-0')
    expect(rpc).not.toHaveBeenCalledWith(
      'request_agent_action',
      expect.anything(),
    )
  })

  it('runs a lookup at once, whatever the permissions say', async () => {
    const rpc = guarded('pending', [{ id: 'row' }])

    const result = await call(
      {
        action: 'query_storage_readings',
        arguments: {},
      },
      ctx({ client: client(rpc) }),
    )

    expect(result.isError).toBeUndefined()
    expect(rpc).toHaveBeenCalledWith('query_storage_readings', {})
    expect(rpc).not.toHaveBeenCalledWith(
      'request_agent_action',
      expect.anything(),
    )
  })

  it('rejects unknown arguments, bad ids and missing required ones', async () => {
    const rpc = vi.fn()
    const context = ctx({ client: client(rpc) })
    expect(
      (await call({ action: 'cancel_reagent_order', arguments: {} }, context))
        .isError,
    ).toBe(true)
    expect(
      (
        await call(
          { action: 'cancel_reagent_order', arguments: { p_order_id: 'nope' } },
          context,
        )
      ).isError,
    ).toBe(true)
    expect(
      (
        await call(
          {
            action: 'cancel_reagent_order',
            arguments: { p_order_id: ORDER_ID, extra: 1 },
          },
          context,
        )
      ).isError,
    ).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('needs the scope of the action: a read scope cannot write', async () => {
    const rpc = vi.fn()

    const result = await call(
      { action: 'cancel_reagent_order', arguments: { p_order_id: ORDER_ID } },
      ctx({ scopes: ['lab:read'], client: client(rpc) }),
    )

    expect(result.isError).toBe(true)
    expect(result.content[0].text).toContain('lab:write')
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses a service credential and a workspace that has not switched it on', async () => {
    const rpc = vi.fn()

    const service = await call(
      { action: 'cancel_reagent_order', arguments: { p_order_id: ORDER_ID } },
      ctx({
        actor: { kind: 'service_credential', id: 'svc' },
        client: client(rpc),
      }),
    )

    expect(service.isError).toBe(true)

    const off = await call(
      { action: 'cancel_reagent_order', arguments: { p_order_id: ORDER_ID } },
      ctx({ flags: { ...flags, mcp_lab: false }, client: client(rpc) }),
    )

    expect(off.isError).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('lists every lab action in the tool description', async () => {
    const response = await handleMcpMessage(
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} },
      ctx(),
    )

    const tools = z
      .object({
        result: z.object({
          tools: z.array(
            z.object({ name: z.string(), description: z.string() }),
          ),
        }),
      })
      .parse(response).result.tools

    const tool = tools.find((t) => t.name === LAB_ACT_TOOL_NAME)

    for (const name of Object.keys(LAB_RPCS)) {
      expect(tool?.description).toContain(`- ${name}(`)
    }
  })
})
