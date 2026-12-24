import { defineOperations } from '#/lib/operations/descriptor'

export const PLUGIN_TRUSTED_KEYS_TOOL = 'sheetbase.plugin_trust.keys'
export const PLUGIN_TRUST_READ_TOOL = 'sheetbase.plugin_trust.read'

export const PLUGIN_TRUST_OPERATIONS = defineOperations([
  {
    name: 'list_plugin_trusted_keys',
    label: 'List the signers a lab trusts',
    summary: 'See the keys this lab trusts to sign plugins',
    description:
      'A plugin can carry a signature. This lists the keys an administrator added to this lab (`keyId`, `name`, `publicKey`, `addedAt`, `addedBy`). Keys that ship with the install are not here; `GET /api/plugins/trust` lists both and says which plugins each signed. Anyone in the lab can read it. Adding and removing a key is a person’s act in Settings, recorded in the audit trail, and is not offered to tokens, agents or pipelines. Changes nothing.',
    kind: 'read',
    scope: 'lab:read',
    inputs: [],
    result: 'json',
    assistant: {
      tool: PLUGIN_TRUSTED_KEYS_TOOL,
      presentation: 'answer',
      vocabulary: 'read',
    },
    pipeline: {},
    docsPage: 'plugin-trust-api.md',
  },
])
