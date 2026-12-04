import { defineFeature } from '../define'
import { AGENT_POLICY_LAB_TABLES } from './api-tables'
import { AGENT_POLICY_EVENT_LABELS, AGENT_POLICY_EVENTS } from './events'
import { AGENT_POLICY_OPERATIONS } from './operations'

export const AGENT_PERMISSION_ACTIONS: readonly string[] = Object.freeze([
  'set_agent_action_policy',
  'set_agent_definition_enabled',
  'disable_agent_operation_policy',
  'update_workspace_ai_feature_flags',
  'update_workspace_ai_settings',
])

export const AGENTS_READ_TOOL = 'sheetbase.agents.list'

export function agentActionAlwaysAsk(key: string): boolean {
  return AGENT_PERMISSION_ACTIONS.includes(key)
}

const NOT_EXPOSED = {
  decide_agent_action:
    'Approving or rejecting what an agent asked to do is a person’s decision in the app; tokens and pipelines are refused, so an agent never approves its own request. The assistant offers it as a card the person presses.',
  decide_agent_operation:
    'Approving or rejecting an agent’s proposal is a person’s decision in the app; credentials are refused.',
  execute_agent_operation:
    'Running an approved proposal is done by the person who approved it, in the app; agents never run proposals for a person.',
  sign_agent_operation:
    'An electronic signature on a proposal is always a person’s own act.',
  change_agent_policy:
    'Changing an agent’s policy is signed by a policy manager in the app. To tighten an agent from a token, switch it off with set_agent_definition_enabled.',
  create_agent_operation_policy:
    'Letting a credential run drafts on its own widens what agents may do and is signed in the app. Turning one off is open: disable_agent_operation_policy.',
  resume_agent_workflow:
    'Resuming a paused workflow lets it carry on spending and acting; a person does it in the app. Pausing and cancelling are open.',
  can_run_ai_evals:
    'Tells the AI settings page whether this person may run the assistant checks; finished runs are on ai_eval_runs.',
  agent_admin_credentials:
    'Lists service credentials with their prefixes for the admin MCP tool, which is gated on its own; tokens read agent permissions per credential on agent_action_policies.',
} as const satisfies Readonly<Record<string, string>>

export const feature = defineFeature({
  name: 'agent-policies',
  operations: AGENT_POLICY_OPERATIONS,
  events: AGENT_POLICY_EVENTS,
  eventLabels: AGENT_POLICY_EVENT_LABELS,
  labTables: AGENT_POLICY_LAB_TABLES,
  notExposed: NOT_EXPOSED,

  agentArea: {
    area: 'Agents and AI',
    match: /(^|_)agents?(_|$)|watcher|^update_workspace_ai_/,
    beforeCore: true,
  },
  assistantReadTools: [AGENTS_READ_TOOL],
})
