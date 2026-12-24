import { defineFeature } from '../define'
import { PLUGIN_TRUST_EVENT_LABELS, PLUGIN_TRUST_EVENTS } from './events'
import {
  PLUGIN_TRUST_OPERATIONS,
  PLUGIN_TRUST_READ_TOOL,
  PLUGIN_TRUSTED_KEYS_TOOL,
} from './operations'

export const feature = defineFeature({
  name: 'plugin-trust',
  operations: PLUGIN_TRUST_OPERATIONS,
  events: PLUGIN_TRUST_EVENTS,
  eventLabels: PLUGIN_TRUST_EVENT_LABELS,
  notExposed: {
    add_plugin_trusted_key:
      'Changes who the lab trusts to sign code: a person does it in Settings, recorded in the audit trail. Not offered to tokens, agents, the assistant or pipelines, like adding a plugin’s code.',
    remove_plugin_trusted_key:
      'Changes who the lab trusts to sign code: a person does it in Settings, recorded in the audit trail. Not offered to tokens, agents, the assistant or pipelines.',
  },
  agentArea: { area: 'Plugin trust', match: /plugin_trust/ },
  assistantReadTools: [PLUGIN_TRUSTED_KEYS_TOOL, PLUGIN_TRUST_READ_TOOL],
})
