import { describe, expect, it, vi } from 'vitest'
import { z } from 'zod'

import type { DataClient } from '../data-client'
import type { AiFeatureFlags } from '../ai-feature-flags'
import { CONTEXT_TOOL_NAME, handleMcpBody, handleMcpMessage } from './handler'
import type { McpContext } from './handler'
import { JSON_RPC_ERRORS } from './protocol'
import { runFileRead, runFileUpload } from './files'
import { runPluginSearch } from './plugin-search'
import { runLabAct, runGuardedLabAct } from './lab'
import { testClient as fakeClient } from './test-transport'

const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111'
const DATASET_ID = '22222222-2222-4222-8222-222222222222'

const allFeatureFlags: AiFeatureFlags = {
  assistant: true,
  mcp_read: true,
  mcp_draft: true,
  mcp_workflow: true,
  mcp_admin_read: true,
  mcp_admin_propose: true,
  mcp_lab: true,
}

function withFlags(overrides: Partial<AiFeatureFlags>): AiFeatureFlags {
  return { ...allFeatureFlags, ...overrides }
}

function context(
  scopes: McpContext['scopes'],
  client: DataClient = fakeClient(),
  actor: McpContext['actor'] = { kind: 'user', id: 'user-1' },
  flags: AiFeatureFlags = allFeatureFlags,
): McpContext {
  return {
    workspaceId: WORKSPACE_ID,
    actor,
    scopes,
    flags,
    client,
    credentialId: 'credential-1',
  }
}

interface TestResponse {
  result?: unknown
  error?: { code: number }
}

async function request(
  method: string,
  params: { [name: string]: z.JSONType },
  ctx: McpContext,
): Promise<TestResponse | null> {
  return handleMcpMessage({ jsonrpc: '2.0', id: 1, method, params }, ctx)
}

function toolsOf(response: TestResponse | null) {
  return z
    .object({
      tools: z.array(
        z.object({
          name: z.string(),
          inputSchema: z.object({ type: z.string() }),
        }),
      ),
    })
    .parse(response?.result).tools
}

describe('MCP initialize and discovery', () => {
  it('advertises the supported protocol, tools, resources and prompts', async () => {
    const response = await request('initialize', {}, context(['datasets:read']))
    expect(response).not.toBeNull()

    const result = z
      .object({
        protocolVersion: z.string(),
        serverInfo: z.object({ name: z.string() }),
        instructions: z.string(),
        capabilities: z.object({
          tools: z.object({}),
          resources: z.object({}),
          prompts: z.object({}),
        }),
      })
      .parse(response?.result)

    expect(result.protocolVersion).toBe('2025-06-18')
    expect(result.serverInfo).toMatchObject({ name: 'sheetbase' })
    expect(result.instructions).toContain('propose_agent_operation')
    const capabilities = result.capabilities
    expect(capabilities).toHaveProperty('tools')
    expect(capabilities).toHaveProperty('resources')
    expect(capabilities).toHaveProperty('prompts')
  })

  it('lists only tools the credential can use', async () => {
    const readOnly = await request('tools/list', {}, context(['datasets:read']))

    const readTools = toolsOf(readOnly)

    expect(readTools.map((tool) => tool.name)).toContain(
      'sheetbase.dataset_rows.query',
    )
    expect(readTools.map((tool) => tool.name)).not.toContain(
      'sheetbase.pipeline_definition.draft',
    )
    expect(readTools.map((tool) => tool.name)).toContain(CONTEXT_TOOL_NAME)

    const writer = await request(
      'tools/list',
      {},
      context(['agent_operations:write', 'pipelines:write']),
    )

    const writeTools = toolsOf(writer)

    expect(writeTools.map((tool) => tool.name)).toContain(
      'sheetbase.pipeline_definition.draft',
    )
    expect(writeTools.map((tool) => tool.name)).not.toContain(CONTEXT_TOOL_NAME)

    const underScoped = await request(
      'tools/list',
      {},
      context(['agent_operations:write']),
    )

    const underScopedTools = toolsOf(underScoped)

    expect(underScopedTools.map((tool) => tool.name)).not.toContain(
      'sheetbase.pipeline_definition.draft',
    )
  })

  it('publishes object-shaped JSON Schema for every tool', async () => {
    const response = await request(
      'tools/list',
      {},
      context(['datasets:read', 'agent_operations:write', 'pipelines:write']),
    )

    const tools = toolsOf(response)

    for (const tool of tools) {
      expect(tool.inputSchema.type).toBe('object')
    }
  })
})

describe('MCP read tools', () => {
  it('maps the dataset read tool onto the canonical RPC arguments', async () => {
    const rpc = vi.fn<DataClient['rpc']>().mockResolvedValue({
      rows: [],
      total: 0,
    })

    const client = fakeClient({ rpc })

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.dataset_rows.query',
        arguments: { datasetId: DATASET_ID, limit: 10 },
      },
      context(['datasets:read'], client),
    )

    expect(rpc).toHaveBeenCalledWith('query_dataset_rows', {
      p_dataset_id: DATASET_ID,
      p_limit: 10,
      p_offset: 0,
    })
    expect(response?.result).toMatchObject({
      content: [{ type: 'text' }],
      structuredContent: { rows: [], total: 0 },
    })
  })

  it('refuses a tool the credential has no scope for', async () => {
    const client = fakeClient()

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.dataset_rows.query',
        arguments: { datasetId: DATASET_ID },
      },
      context(['projects:read'], client),
    )

    expect(client.rpc).not.toHaveBeenCalled()
    expect(response?.result).toMatchObject({ isError: true })
  })

  it('rejects arguments that do not match the schema', async () => {
    const client = fakeClient()

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.dataset_rows.query',
        arguments: { datasetId: 'not-a-uuid' },
      },
      context(['datasets:read'], client),
    )

    expect(client.rpc).not.toHaveBeenCalled()
    expect(response?.result).toMatchObject({ isError: true })
  })
})

describe('MCP draft tools', () => {
  it('wraps a draft in propose_agent_operation with MCP provenance', async () => {
    const proposal = { id: 'proposal-1', status: 'pending' }
    const rpc = vi.fn<DataClient['rpc']>().mockResolvedValue(proposal)
    const client = fakeClient({ rpc })

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.pipeline_definition.draft',
        arguments: {
          kind: 'pipeline_definition.create',
          workspaceId: WORKSPACE_ID,
          key: 'qc_check',
          name: 'QC check',
        },
        _meta: {
          clientName: 'Claude Code',
          modelProvider: 'anthropic',
          modelName: 'claude-sonnet-5',
          idempotencyKey: 'idem-1',
        },
      },
      context(['agent_operations:write', 'pipelines:write'], client),
    )

    expect(rpc).toHaveBeenCalledWith(
      'propose_agent_operation',
      expect.objectContaining({
        p_workspace_id: WORKSPACE_ID,
        p_idempotency_key: 'idem-1',
        p_operation: expect.objectContaining({
          kind: 'pipeline_definition.create',
          key: 'qc_check',
        }),
        p_provenance: expect.objectContaining({
          agentName: 'Claude Code',
          model: expect.objectContaining({
            provider: 'anthropic',
            name: 'claude-sonnet-5',
          }),
        }),
      }),
    )
    expect(response?.result).toMatchObject({
      structuredContent: proposal,
    })
  })

  it('refuses a draft when the token lacks the operation write scope', async () => {
    const client = fakeClient()

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.pipeline_definition.draft',
        arguments: {
          kind: 'pipeline_definition.create',
          workspaceId: WORKSPACE_ID,
          key: 'qc_check',
          name: 'QC check',
        },
      },
      context(['agent_operations:write'], client),
    )

    expect(client.rpc).not.toHaveBeenCalled()
    expect(response?.result).toMatchObject({ isError: true })
  })

  it('lists the notebook block tool only with the projects write scope', async () => {
    const scoped = await request(
      'tools/list',
      {},
      context(['agent_operations:write', 'projects:write']),
    )

    expect(toolsOf(scoped).map((tool) => tool.name)).toContain(
      'sheetbase.notebook_block.insert',
    )

    const underScoped = await request(
      'tools/list',
      {},
      context(['agent_operations:write']),
    )

    expect(toolsOf(underScoped).map((tool) => tool.name)).not.toContain(
      'sheetbase.notebook_block.insert',
    )
  })

  it('wraps a notebook block insert in a proposal with its revision', async () => {
    const proposal = { id: 'proposal-notebook', status: 'pending' }
    const rpc = vi.fn<DataClient['rpc']>().mockResolvedValue(proposal)
    const client = fakeClient({ rpc })

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.notebook_block.insert',
        arguments: {
          kind: 'notebook_block.insert',
          recordId: WORKSPACE_ID,
          afterBlockId: null,
          block: {
            type: 'paragraph',
            payload: { text: 'Prepared sample.' },
            payloadSchemaVersion: 1,
          },
          expectedRevision: 7,
        },
        _meta: { idempotencyKey: 'idem-notebook' },
      },
      context(['agent_operations:write', 'projects:write'], client),
    )

    expect(rpc).toHaveBeenCalledWith(
      'propose_agent_operation',
      expect.objectContaining({
        p_workspace_id: WORKSPACE_ID,
        p_idempotency_key: 'idem-notebook',
        p_operation: {
          kind: 'notebook_block.insert',
          recordId: WORKSPACE_ID,
          afterBlockId: null,
          block: {
            type: 'paragraph',
            payload: { text: 'Prepared sample.' },
            payloadSchemaVersion: 1,
          },
          expectedRevision: 7,
        },
      }),
    )
    expect(response?.result).toMatchObject({
      structuredContent: proposal,
    })
  })

  it('proposes a record creation only with projects:write', async () => {
    const proposal = { id: 'proposal-record', status: 'pending' }
    const rpc = vi.fn<DataClient['rpc']>().mockResolvedValue(proposal)
    const client = fakeClient({ rpc })

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.record.create',
        arguments: {
          kind: 'record.create',
          workspaceId: WORKSPACE_ID,
          projectId: DATASET_ID,
          recordKind: 'experiment',
          title: 'Agent-created experiment',
        },
        _meta: { idempotencyKey: 'idem-record' },
      },
      context(['agent_operations:write', 'projects:write'], client),
    )

    expect(rpc).toHaveBeenCalledWith(
      'propose_agent_operation',
      expect.objectContaining({
        p_workspace_id: WORKSPACE_ID,
        p_idempotency_key: 'idem-record',
        p_operation: expect.objectContaining({
          kind: 'record.create',
          recordKind: 'experiment',
        }),
      }),
    )
    expect(response?.result).toMatchObject({ structuredContent: proposal })
  })

  it('requires each content-write tool’s own operation scope', async () => {
    const cases = [
      {
        name: 'sheetbase.record.create',
        scope: 'projects:write',
      },
      {
        name: 'sheetbase.record.custom_fields.update',
        scope: 'models:write',
      },
      {
        name: 'sheetbase.sheet_instance.create',
        scope: 'sheets:write',
      },
      {
        name: 'sheetbase.template.instantiate',
        scope: 'projects:write',
      },
    ] as const

    for (const entry of cases) {
      const unscoped = await request(
        'tools/list',
        {},
        context(['agent_operations:write']),
      )

      expect(
        toolsOf(unscoped).map((tool) => tool.name),
        entry.name,
      ).not.toContain(entry.name)

      const scoped = await request(
        'tools/list',
        {},
        context(['agent_operations:write', entry.scope]),
      )

      expect(
        toolsOf(scoped).map((tool) => tool.name),
        entry.name,
      ).toContain(entry.name)
    }
  })

  it('refuses a notebook block proposal without projects:write', async () => {
    const client = fakeClient()

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.notebook_block.insert',
        arguments: {
          kind: 'notebook_block.insert',
          recordId: WORKSPACE_ID,
          block: { type: 'paragraph', payload: {} },
          expectedRevision: 1,
        },
      },
      context(['agent_operations:write'], client),
    )

    expect(client.rpc).not.toHaveBeenCalled()
    expect(response?.result).toMatchObject({ isError: true })
  })

  it('refuses an operation that targets another workspace', async () => {
    const client = fakeClient()

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.pipeline_definition.draft',
        arguments: {
          kind: 'pipeline_definition.create',
          workspaceId: '33333333-3333-4333-8333-333333333333',
          key: 'qc_check',
          name: 'QC check',
        },
      },
      context(['agent_operations:write'], client),
    )

    expect(client.rpc).not.toHaveBeenCalled()
    expect(response?.result).toMatchObject({ isError: true })
  })
})

describe('MCP agent lifecycle tools', () => {
  const provenance = {
    agentId: 'agent-1',
    tool: { name: 'sheetbase.agent.propose', version: '1' },
    model: { provider: 'local', name: 'scripted' },
    invocationId: 'invocation-1',
  }

  it('gates the embedded operation of agent.propose by its write scope', async () => {
    const client = fakeClient()

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.agent.propose',
        arguments: {
          workspaceId: WORKSPACE_ID,
          title: 'Commit rows',
          summary: 'A bounded Dataset commit.',
          operation: {
            kind: 'dataset_rows.commit',
            datasetId: DATASET_ID,
            expectedRevision: 1,
            rows: [{ rowId: 'row-1' }],
          },
          provenance,
          idempotencyKey: 'lifecycle-1',
        },
      },
      context(['agent_operations:write'], client),
    )

    expect(client.rpc).not.toHaveBeenCalled()
    expect(response?.result).toMatchObject({ isError: true })
  })

  it('proposes the nested operation when the write scope is present', async () => {
    const proposal = { id: 'proposal-1', status: 'pending' }
    const rpc = vi.fn<DataClient['rpc']>().mockResolvedValue(proposal)
    const client = fakeClient({ rpc })

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.agent.propose',
        arguments: {
          workspaceId: WORKSPACE_ID,
          title: 'Commit rows',
          summary: 'A bounded Dataset commit.',
          operation: {
            kind: 'dataset_rows.commit',
            datasetId: DATASET_ID,
            expectedRevision: 1,
            rows: [{ rowId: 'row-1' }],
          },
          provenance,
          idempotencyKey: 'lifecycle-2',
        },
      },
      context(['agent_operations:write', 'datasets:write'], client),
    )

    expect(rpc).toHaveBeenCalledWith(
      'propose_agent_operation',
      expect.objectContaining({
        p_workspace_id: WORKSPACE_ID,
        p_operation: expect.objectContaining({
          kind: 'dataset_rows.commit',
          datasetId: DATASET_ID,
        }),
        p_provenance: provenance,
        p_idempotency_key: 'lifecycle-2',
      }),
    )
    expect(response?.result).toMatchObject({ structuredContent: proposal })
  })

  it.each<{ [field: string]: z.JSONType }>([
    {},
    { kind: 'not_an_operation' },
    {
      kind: 'dataset_rows.commit',
      datasetId: 'invalid',
      expectedRevision: 1,
      rows: [],
    },
    {
      kind: 'dataset_rows.commit',
      datasetId: DATASET_ID,
      expectedRevision: '1',
      rows: [],
    },
  ])(
    'refuses an invalid embedded proposal operation %# before RPC',
    async (operation) => {
      const client = fakeClient()

      const response = await request(
        'tools/call',
        {
          name: 'sheetbase.agent.propose',
          arguments: {
            workspaceId: WORKSPACE_ID,
            title: 'Invalid proposal',
            summary: 'Must not reach the canonical RPC.',
            operation,
            provenance,
            idempotencyKey: 'invalid-operation',
          },
        },
        context(['agent_operations:write', 'datasets:write'], client),
      )

      expect(response?.result).toMatchObject({ isError: true })
      expect(client.rpc).not.toHaveBeenCalled()
    },
  )

  it('dispatches workflow creation and revision calls to their RPCs', async () => {
    const rpc = vi
      .fn<DataClient['rpc']>()
      .mockResolvedValue({ id: 'workflow-1' })

    const client = fakeClient({ rpc })

    const workflowContext = context(
      [
        'agent_operations:write',
        'schema:write',
        'pipelines:write',
        'datasets:write',
      ],
      client,
    )

    await request(
      'tools/call',
      {
        name: 'sheetbase.agent.workflow_create',
        arguments: {
          workspaceId: WORKSPACE_ID,
          goal: 'Draft a schema',
          plan: { formatVersion: 1, steps: [] },
          budget: {
            maxOperations: 1,
            maxTokens: 1000,
            maxCostMicrousd: 1000,
          },
          initialUsage: { tokens: 0, costMicrousd: 0 },
          provenance,
          idempotencyKey: 'workflow-1',
        },
      },
      workflowContext,
    )
    expect(rpc).toHaveBeenCalledWith(
      'create_agent_workflow',
      expect.objectContaining({
        p_workspace_id: WORKSPACE_ID,
        p_goal: 'Draft a schema',
        p_idempotency_key: 'workflow-1',
      }),
    )

    rpc.mockClear()
    await request(
      'tools/call',
      {
        name: 'sheetbase.agent.workflow_advance',
        arguments: { workflowId: WORKSPACE_ID, expectedRevision: 2 },
      },
      context(['agent_operations:write'], client),
    )
    expect(rpc).toHaveBeenCalledWith('advance_agent_workflow', {
      p_workflow_id: WORKSPACE_ID,
      p_expected_revision: 2,
    })

    rpc.mockClear()
    await request(
      'tools/call',
      {
        name: 'sheetbase.agent.workflow_report_usage',
        arguments: {
          workflowId: WORKSPACE_ID,
          expectedRevision: 3,
          tokens: 10,
          costMicrousd: 20,
        },
      },
      context(['agent_operations:write'], client),
    )
    expect(rpc).toHaveBeenCalledWith('report_agent_workflow_usage', {
      p_workflow_id: WORKSPACE_ID,
      p_expected_revision: 3,
      p_tokens: 10,
      p_cost_microusd: 20,
    })

    rpc.mockClear()
    await request(
      'tools/call',
      {
        name: 'sheetbase.agent.workflow_cancel',
        arguments: {
          workflowId: WORKSPACE_ID,
          expectedRevision: 4,
          reason: 'No longer needed',
        },
      },
      context(['agent_operations:write'], client),
    )
    expect(rpc).toHaveBeenCalledWith('cancel_agent_workflow', {
      p_workflow_id: WORKSPACE_ID,
      p_expected_revision: 4,
      p_reason: 'No longer needed',
    })
  })
})

describe('MCP workspace AI access flags', () => {
  it('hides and refuses read tools when mcp_read is off', async () => {
    const client = fakeClient()
    const flags = withFlags({ mcp_read: false })

    const list = await request(
      'tools/list',
      {},
      context(['datasets:read'], client, undefined, flags),
    )

    const names = toolsOf(list).map((tool) => tool.name)

    expect(names).not.toContain(CONTEXT_TOOL_NAME)
    expect(names).not.toContain('sheetbase.dataset_rows.query')

    const call = await request(
      'tools/call',
      {
        name: 'sheetbase.dataset_rows.query',
        arguments: { datasetId: DATASET_ID },
      },
      context(['datasets:read'], client, undefined, flags),
    )

    expect(client.rpc).not.toHaveBeenCalled()
    expect(call?.result).toMatchObject({ isError: true })
  })

  it('hides and refuses draft tools when mcp_draft is off', async () => {
    const client = fakeClient()
    const flags = withFlags({ mcp_draft: false })
    const scopes = ['agent_operations:write', 'pipelines:write'] as const

    const list = await request(
      'tools/list',
      {},
      context([...scopes], client, undefined, flags),
    )

    const names = toolsOf(list).map((tool) => tool.name)

    expect(names).not.toContain('sheetbase.pipeline_definition.draft')

    const call = await request(
      'tools/call',
      {
        name: 'sheetbase.pipeline_definition.draft',
        arguments: {
          kind: 'pipeline_definition.create',
          workspaceId: WORKSPACE_ID,
          key: 'qc_check',
          name: 'QC check',
        },
      },
      context([...scopes], client, undefined, flags),
    )

    expect(client.rpc).not.toHaveBeenCalledWith(
      'propose_agent_operation',
      expect.anything(),
    )
    expect(call?.result).toMatchObject({ isError: true })
  })

  it('hides workflow tools when mcp_workflow is off', async () => {
    const scopes = [
      'agent_operations:write',
      'schema:write',
      'pipelines:write',
      'datasets:write',
    ] as const

    const enabled = await request(
      'tools/list',
      {},
      context([...scopes], fakeClient(), undefined, allFeatureFlags),
    )

    expect(toolsOf(enabled).map((tool) => tool.name)).toContain(
      'sheetbase.agent.workflow_create',
    )

    const disabled = await request(
      'tools/list',
      {},
      context(
        [...scopes],
        fakeClient(),
        undefined,
        withFlags({ mcp_workflow: false }),
      ),
    )

    expect(toolsOf(disabled).map((tool) => tool.name)).not.toContain(
      'sheetbase.agent.workflow_create',
    )
  })

  it('hides and refuses admin reads when mcp_admin_read is off', async () => {
    const client = fakeClient()
    const flags = withFlags({ mcp_admin_read: false })

    const list = await request(
      'tools/list',
      {},
      context(['admin:read'], client, undefined, flags),
    )

    expect(toolsOf(list).map((tool) => tool.name)).not.toContain(
      'sheetbase.admin.read',
    )

    const call = await request(
      'tools/call',
      {
        name: 'sheetbase.admin.read',
        arguments: { resource: 'workspace' },
      },
      context(['admin:read'], client, undefined, flags),
    )

    expect(client.rpc).not.toHaveBeenCalled()
    expect(call?.result).toMatchObject({ isError: true })
  })

  it('hides and refuses admin proposals when mcp_admin_propose is off', async () => {
    const client = fakeClient()
    const scopes = ['agent_operations:write', 'admin:write'] as const
    const flags = withFlags({ mcp_admin_propose: false })

    const list = await request(
      'tools/list',
      {},
      context([...scopes], client, undefined, flags),
    )

    expect(toolsOf(list).map((tool) => tool.name)).not.toContain(
      'sheetbase.workspace_ai_settings.update',
    )

    const call = await request(
      'tools/call',
      {
        name: 'sheetbase.workspace_ai_settings.update',
        arguments: {
          kind: 'workspace_ai_settings.update',
          workspaceId: WORKSPACE_ID,
          enabled: true,
          providerProfile: 'local',
          model: 'sheetbase-assist-1',
          cloudEgressEnabled: false,
          maxTokensPerCall: 1000,
          maxCostMicrousdPerCall: 0,
        },
      },
      context([...scopes], client, undefined, flags),
    )

    expect(client.rpc).not.toHaveBeenCalledWith(
      'propose_agent_operation',
      expect.anything(),
    )
    expect(call?.result).toMatchObject({ isError: true })
  })

  it('does not let a flag substitute for a missing scope', async () => {
    const list = await request(
      'tools/list',
      {},
      context(['datasets:read'], fakeClient(), undefined, allFeatureFlags),
    )

    expect(toolsOf(list).map((tool) => tool.name)).not.toContain(
      'sheetbase.admin.read',
    )
  })
})

describe('MCP canonical read', () => {
  it('lists and reads an allowlisted collection with its scope', async () => {
    const list = vi
      .fn<DataClient['list']>()
      .mockResolvedValue([{ id: 'ds-1', name: 'Growth' }])

    const client = fakeClient({ list })

    const tools = await request(
      'tools/list',
      {},
      context(['datasets:read'], client),
    )

    expect(toolsOf(tools).map((tool) => tool.name)).toContain(
      'sheetbase.canonical.read',
    )

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.canonical.read',
        arguments: { resource: 'datasets', limit: 5 },
      },
      context(['datasets:read'], client),
    )

    expect(list).toHaveBeenCalledWith(
      'datasets',
      expect.stringContaining('select='),
    )
    expect(response?.result).toMatchObject({
      structuredContent: { resource: 'datasets', returned: 1 },
    })
  })

  it('refuses a resource the credential has no read scope for', async () => {
    const client = fakeClient()

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.canonical.read',
        arguments: { resource: 'pipelines', limit: 5 },
      },
      context(['datasets:read'], client),
    )

    expect(client.list).not.toHaveBeenCalled()
    expect(response?.result).toMatchObject({ isError: true })
  })

  it('refuses an unpublished filter column before querying', async () => {
    const client = fakeClient()

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.canonical.read',
        arguments: {
          resource: 'datasets',
          filters: { not_a_column: 'x' },
        },
      },
      context(['datasets:read'], client),
    )

    expect(client.list).not.toHaveBeenCalled()
    expect(response?.result).toMatchObject({ isError: true })
  })

  it('refuses canonical reads when mcp_read is off', async () => {
    const client = fakeClient()
    const flags = withFlags({ mcp_read: false })

    const tools = await request(
      'tools/list',
      {},
      context(['datasets:read'], client, undefined, flags),
    )

    expect(toolsOf(tools).map((tool) => tool.name)).not.toContain(
      'sheetbase.canonical.read',
    )

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.canonical.read',
        arguments: { resource: 'datasets' },
      },
      context(['datasets:read'], client, undefined, flags),
    )

    expect(response?.result).toMatchObject({ isError: true })
  })

  it('marks pipeline logs untrusted and redacts a connection string', async () => {
    const list = vi.fn<DataClient['list']>().mockResolvedValue([
      {
        sequence: 3,
        message: 'postgresql://user:pass@db/app failed',
        detail: { password: 'hunter2' },
      },
    ])

    const client = fakeClient({ list })

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.canonical.read',
        arguments: {
          resource: 'pipeline_run_logs',
          filters: {
            run_id: '00000000-0000-4000-8000-000000000404',
          },
        },
      },
      context(['pipelines:read'], client),
    )

    expect(response?.result).toMatchObject({
      structuredContent: { resource: 'pipeline_run_logs', untrusted: true },
    })
    const text = JSON.stringify(response?.result)
    expect(text).not.toContain('hunter2')
    expect(text).not.toContain('postgresql://')
  })

  it('allows a service token with the read scope', async () => {
    const list = vi.fn<DataClient['list']>().mockResolvedValue([{ id: 'ds-1' }])

    const client = fakeClient({ list })

    const tools = await request(
      'tools/list',
      {},
      context(['datasets:read'], client, {
        kind: 'service_credential',
        id: 'credential-1',
      }),
    )

    expect(toolsOf(tools).map((tool) => tool.name)).toContain(
      'sheetbase.canonical.read',
    )

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.canonical.read',
        arguments: { resource: 'datasets' },
      },
      context(['datasets:read'], client, {
        kind: 'service_credential',
        id: 'credential-1',
      }),
    )

    expect(response?.result).not.toMatchObject({ isError: true })
  })
})

describe('MCP administration tools', () => {
  const memberRow = (role: string) => ({
    user_id: 'user-1',
    name: 'User One',
    role,
    client_id: null,
    client_name: null,
  })

  function adminClient(role = 'owner'): DataClient {
    const rpc = vi.fn<DataClient['rpc']>().mockImplementation(async (name) => {
      if (name === 'workspace_members_list') return [memberRow(role)]

      if (name === 'agent_admin_credentials') {
        return [
          {
            id: 'credential-1',
            name: 'Agent',
            kind: 'personal',
            scopes: ['admin:read'],
          },
        ]
      }

      return {}
    })

    return fakeClient({
      rpc,
      list: vi.fn<DataClient['list']>().mockImplementation(async (resource) => {
        if (resource === 'workspace_settings') {
          return [{ workspace_id: WORKSPACE_ID, ai_enabled: true }]
        }

        return []
      }),
      count: vi.fn(async () => 2),
    })
  }

  it('lists the admin read tool only for a personal token with admin:read', async () => {
    const personal = await request(
      'tools/list',
      {},
      context(['admin:read'], adminClient()),
    )

    const personalTools = toolsOf(personal)

    expect(personalTools.map((tool) => tool.name)).toContain(
      'sheetbase.admin.read',
    )

    const service = await request(
      'tools/list',
      {},
      context(['admin:read'], adminClient(), {
        kind: 'service_credential',
        id: 'credential-1',
      }),
    )

    const serviceTools = toolsOf(service)

    expect(serviceTools.map((tool) => tool.name)).not.toContain(
      'sheetbase.admin.read',
    )
  })

  it('reads workspace settings and counts after the member role check', async () => {
    const client = adminClient('admin')

    const response = await request(
      'tools/call',
      { name: 'sheetbase.admin.read', arguments: { resource: 'workspace' } },
      context(['admin:read'], client),
    )

    expect(client.rpc).toHaveBeenCalledWith('workspace_members_list', {})
    expect(response?.result).toMatchObject({
      structuredContent: {
        resource: 'workspace',
        settings: { workspace_id: WORKSPACE_ID, ai_enabled: true },
        counts: { members: 1, records: 2 },
      },
    })
  })

  it('reads non-allowlisted domain metadata without sensitive columns', async () => {
    for (const resource of [
      'instruments',
      'protocol_versions',
      'pipeline_schedules',
      'analysis_definitions',
    ] as const) {
      const client = adminClient('steward')

      const response = await request(
        'tools/call',
        { name: 'sheetbase.admin.read', arguments: { resource } },
        context(['admin:read'], client),
      )

      expect(response?.result).toMatchObject({
        structuredContent: { resource, items: [] },
      })
      const query = vi.mocked(client.list).mock.calls.at(-1)?.[1] ?? ''
      const columns = query.split('?select=')[1]?.split('&')[0] ?? ''
      expect(columns).not.toBe('')

      if (resource === 'instruments') expect(columns).not.toContain('config')

      if (resource === 'analysis_definitions')
        expect(columns).not.toContain('definition')
    }
  })

  it('refuses an admin read for a member without an administration role', async () => {
    const client = adminClient('member')

    const response = await request(
      'tools/call',
      { name: 'sheetbase.admin.read', arguments: { resource: 'workspace' } },
      context(['admin:read'], client),
    )

    expect(client.list).not.toHaveBeenCalled()
    expect(response?.result).toMatchObject({ isError: true })
  })

  it('refuses credential metadata for an admin who is not an owner', async () => {
    const client = adminClient('admin')

    const response = await request(
      'tools/call',
      { name: 'sheetbase.admin.read', arguments: { resource: 'credentials' } },
      context(['admin:read'], client),
    )

    expect(client.rpc).not.toHaveBeenCalledWith('agent_admin_credentials', {})
    expect(response?.result).toMatchObject({ isError: true })
  })

  it('returns owner credential metadata without secrets', async () => {
    const client = adminClient('owner')

    const response = await request(
      'tools/call',
      { name: 'sheetbase.admin.read', arguments: { resource: 'credentials' } },
      context(['admin:read'], client),
    )

    expect(response?.result).toMatchObject({
      structuredContent: {
        items: [
          {
            id: 'credential-1',
            name: 'Agent',
            kind: 'personal',
            scopes: ['admin:read'],
          },
        ],
      },
    })
    const text = JSON.stringify(response?.result)
    expect(text).not.toContain('secret')
    expect(text).not.toContain('hash')
  })

  it('refuses an administration proposal without admin:write', async () => {
    const client = adminClient()

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.workspace_ai_settings.update',
        arguments: {
          kind: 'workspace_ai_settings.update',
          workspaceId: WORKSPACE_ID,
          enabled: true,
          providerProfile: 'local',
          model: 'sheetbase-assist-1',
          cloudEgressEnabled: false,
          maxTokensPerCall: 1000,
          maxCostMicrousdPerCall: 0,
        },
      },
      context(['agent_operations:write'], client),
    )

    expect(client.rpc).not.toHaveBeenCalledWith(
      'propose_agent_operation',
      expect.anything(),
    )
    expect(response?.result).toMatchObject({ isError: true })
  })

  it('proposes an administration change with both scopes', async () => {
    const proposal = { id: 'proposal-1', approval_policy: 'human_required' }
    const rpc = vi.fn<DataClient['rpc']>().mockResolvedValue(proposal)
    const client = fakeClient({ rpc })

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.workspace_ai_settings.update',
        arguments: {
          kind: 'workspace_ai_settings.update',
          workspaceId: WORKSPACE_ID,
          enabled: true,
          providerProfile: 'local',
          model: 'sheetbase-assist-1',
          cloudEgressEnabled: false,
          maxTokensPerCall: 1000,
          maxCostMicrousdPerCall: 0,
        },
      },
      context(['agent_operations:write', 'admin:write'], client),
    )

    expect(rpc).toHaveBeenCalledWith(
      'propose_agent_operation',
      expect.objectContaining({
        p_operation: expect.objectContaining({
          kind: 'workspace_ai_settings.update',
          workspaceId: WORKSPACE_ID,
        }),
      }),
    )
    expect(response?.result).toMatchObject({ structuredContent: proposal })
  })
})

describe('MCP resources and prompts', () => {
  it('serves the shared domain resource text', async () => {
    const list = await request('resources/list', {}, context([]))

    const resources = z
      .object({ resources: z.array(z.object({ uri: z.string() })) })
      .parse(list?.result).resources

    expect(resources.map((resource) => resource.uri)).toContain(
      'sheetbase://domain/core-model',
    )

    const read = await request(
      'resources/read',
      { uri: 'sheetbase://domain/core-model' },
      context([]),
    )

    const contents = z
      .object({ contents: z.array(z.object({ text: z.string() })) })
      .parse(read?.result).contents

    expect(contents[0]?.text).toContain('Sheetbase core model')
  })

  it('builds a cited explanation prompt and rejects a missing argument', async () => {
    const good = await request(
      'prompts/get',
      {
        name: 'sheetbase.explain_object',
        arguments: { objectKind: 'dataset', objectId: DATASET_ID },
      },
      context([]),
    )

    const messages = z
      .object({
        messages: z.array(
          z.object({ content: z.object({ text: z.string() }) }),
        ),
      })
      .parse(good?.result).messages

    expect(messages[0]?.content.text).toContain(DATASET_ID)
    expect(messages[0]?.content.text).toContain('stable id')

    const bad = await request(
      'prompts/get',
      { name: 'sheetbase.explain_object', arguments: {} },
      context([]),
    )

    expect(bad).toMatchObject({
      error: { code: JSON_RPC_ERRORS.invalidParams },
    })
  })
})

const MALFORMED_HTTP_BODIES: (z.core.util.JSONType | undefined)[] = [
  null,
  false,
  'not a request',
  [],
  {},
  { jsonrpc: '1.0', id: 1, method: 'ping' },
  { jsonrpc: '2.0', id: null, method: 'ping' },
  { jsonrpc: '2.0', id: 1, method: 123 },
  { jsonrpc: '2.0', id: 1, method: 'ping', params: [] },
  { jsonrpc: '2.0', id: 1, method: 'ping', params: null },
]

describe('MCP protocol errors', () => {
  it.each(MALFORMED_HTTP_BODIES)(
    'rejects malformed HTTP input %# before dispatch',
    async (body) => {
      const client = fakeClient()
      const response = await handleMcpBody(body, context(['lab:write'], client))

      expect(response).toMatchObject({
        id: null,
        error: { code: JSON_RPC_ERRORS.invalidRequest },
      })
      expect(client.rpc).not.toHaveBeenCalled()
    },
  )

  it('decodes valid requests and notifications without changing their response contract', async () => {
    expect(
      await handleMcpBody(
        { jsonrpc: '2.0', id: 'probe', method: 'ping' },
        context([]),
      ),
    ).toEqual({ jsonrpc: '2.0', id: 'probe', result: {} })
    expect(
      await handleMcpBody(
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        context([]),
      ),
    ).toBeNull()
  })

  it.each([null, [], 'input', { unexpected: true }])(
    'rejects malformed standalone tool input %# before I/O',
    async (input) => {
      const client = fakeClient()

      const fileContext = {
        workspaceId: WORKSPACE_ID,
        userId: 'user-1',
        credentialId: 'credential-1',
        token: 'unit-test-only',
      }

      expect(await runFileRead(input, fileContext)).toMatchObject({ ok: false })
      expect(await runFileUpload(input, fileContext)).toMatchObject({
        ok: false,
      })
      expect(
        await runPluginSearch(input, {
          client,
          workspaceId: WORKSPACE_ID,
          actorUserId: 'user-1',
        }),
      ).toMatchObject({ isError: true })
      expect(await runLabAct(input, ['lab:write'], client)).toMatchObject({
        ok: false,
        code: 'invalid_arguments',
      })
      expect(
        await runGuardedLabAct(input, {
          client,
          workspaceId: WORKSPACE_ID,
          credentialId: 'credential-1',
          scopes: ['lab:write'],
        }),
      ).toMatchObject({ ok: false, code: 'invalid_arguments' })
      expect(client.rpc).not.toHaveBeenCalled()
      expect(client.list).not.toHaveBeenCalled()
    },
  )

  it('returns method-not-found for an unknown method', async () => {
    const response = await request('no/such/method', {}, context([]))
    expect(response).toMatchObject({
      error: { code: JSON_RPC_ERRORS.methodNotFound },
    })
  })

  it('produces no response for a notification', async () => {
    const response = await handleMcpMessage(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      context([]),
    )

    expect(response).toBeNull()
  })

  it('reports an unknown tool as a tool error, not a protocol error', async () => {
    const response = await request(
      'tools/call',
      { name: 'sheetbase.nope', arguments: {} },
      context(['datasets:read']),
    )

    expect(response?.result).toMatchObject({ isError: true })
  })
})

describe('MCP spend and usage reports', () => {
  it('offers the reports only with the facility read scope, and calls the report RPCs', async () => {
    const without = await request('tools/list', {}, context(['datasets:read']))

    const names = toolsOf(without).map((tool) => tool.name)

    expect(names).not.toContain('sheetbase.spend.report')

    const rpc = vi
      .fn<DataClient['rpc']>()
      .mockResolvedValue([{ order_id: 'o1' }])

    const ctx = context(['facility:read'], fakeClient({ rpc }))

    const listed = await request('tools/list', {}, ctx)
    const tools = toolsOf(listed)
    expect(tools.map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'sheetbase.spend.report',
        'sheetbase.usage.report',
      ]),
    )

    const called = await request(
      'tools/call',
      {
        name: 'sheetbase.spend.report',
        arguments: {
          workspaceId: WORKSPACE_ID,
          from: '2026-10-01T00:00:00Z',
          to: '2026-11-01T00:00:00Z',
        },
      },
      ctx,
    )

    expect(called?.result).toMatchObject({
      structuredContent: expect.anything(),
    })
    expect(rpc).toHaveBeenCalledWith('report_spend_lines', {
      p_workspace_id: WORKSPACE_ID,
      p_from: '2026-10-01T00:00:00Z',
      p_to: '2026-11-01T00:00:00Z',
    })
  })
})

describe('MCP money proposals', () => {
  const ORDER_ID = '00000000-0000-4000-8000-0000000000a1'
  const INSTRUMENT_ID = '00000000-0000-4000-8000-0000000000a2'

  it('offers the money proposals only with the facility write scope', async () => {
    const names = async (scopes: Parameters<typeof context>[0]) =>
      toolsOf(await request('tools/list', {}, context(scopes))).map(
        (tool) => tool.name,
      )

    expect(await names(['agent_operations:write'])).not.toContain(
      'sheetbase.reagent_order.mark_ordered',
    )
    expect(await names(['agent_operations:write', 'facility:write'])).toEqual(
      expect.arrayContaining([
        'sheetbase.reagent_order.mark_ordered',
        'sheetbase.reagent_order.set_price',
        'sheetbase.instrument_rate.set',
      ]),
    )
  })

  it('refuses a money proposal without the facility write scope', async () => {
    const rpc = vi.fn<DataClient['rpc']>().mockResolvedValue({})

    const response = await request(
      'tools/call',
      {
        name: 'sheetbase.reagent_order.set_price',
        arguments: {
          kind: 'reagent_order.set_price',
          orderId: ORDER_ID,
          totalPrice: null,
        },
      },
      context(['agent_operations:write'], fakeClient({ rpc })),
    )

    expect(rpc).not.toHaveBeenCalled()
    expect(response?.result).toMatchObject({ isError: true })
  })

  it('wraps a price and a rate in a proposal that a person approves', async () => {
    const proposal = { id: 'proposal-money', approval_policy: 'human_required' }
    const rpc = vi.fn<DataClient['rpc']>().mockResolvedValue(proposal)

    const ctx = context(
      ['agent_operations:write', 'facility:write'],
      fakeClient({ rpc }),
    )

    const priced = await request(
      'tools/call',
      {
        name: 'sheetbase.reagent_order.mark_ordered',
        arguments: {
          kind: 'reagent_order.mark_ordered',
          orderId: ORDER_ID,
          totalPrice: 64.5,
          currency: 'GBP',
        },
      },
      ctx,
    )

    expect(priced?.result).toMatchObject({ structuredContent: proposal })

    const rated = await request(
      'tools/call',
      {
        name: 'sheetbase.instrument_rate.set',
        arguments: {
          kind: 'instrument_rate.set',
          instrumentId: INSTRUMENT_ID,
          ratePerHour: null,
        },
      },
      ctx,
    )

    expect(rated?.result).toMatchObject({ structuredContent: proposal })
    expect(rpc).toHaveBeenCalledWith(
      'propose_agent_operation',
      expect.objectContaining({
        p_operation: expect.objectContaining({
          kind: 'reagent_order.mark_ordered',
          currency: 'GBP',
        }),
      }),
    )
  })
})

describe('MCP directory sync status', () => {
  it('is offered with the people read scope and calls the status RPC', async () => {
    const without = await request('tools/list', {}, context(['datasets:read']))
    expect(toolsOf(without).map((tool) => tool.name)).not.toContain(
      'sheetbase.directory_sync.status',
    )

    const rpc = vi
      .fn<DataClient['rpc']>()
      .mockResolvedValue({ active_tokens: 1 })

    const ctx = context(['people:read'], fakeClient({ rpc }))

    const listed = await request('tools/list', {}, ctx)
    expect(toolsOf(listed).map((tool) => tool.name)).toContain(
      'sheetbase.directory_sync.status',
    )
    await request(
      'tools/call',
      {
        name: 'sheetbase.directory_sync.status',
        arguments: { workspaceId: WORKSPACE_ID },
      },
      ctx,
    )
    expect(rpc).toHaveBeenCalledWith('directory_sync_status', {
      p_workspace_id: WORKSPACE_ID,
    })
  })
})
