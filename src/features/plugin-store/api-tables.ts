import type { LabTable } from '#/lib/lab-api-surface'

export const PLUGIN_STORE_LAB_TABLES = {
  plugin_store: {
    summary:
      'What plugins keep for the lab: one row per plugin (`extension_key`) and `key`, with the JSON `value`, its `size_bytes` and a `version` that goes up with each change. Everyone in the lab can read it. A plugin sees only its own keys when it asks from its own code. It is removed with the plugin. Change it with `set_plugin_store_value` and `delete_plugin_store_value`.',
    scope: 'lab:read',
    columns: [
      ['workspace_id', 'uuid', 1],
      ['extension_key', 'text', 1],
      ['key', 'text', 1],
      ['value', 'json', 1],
      ['size_bytes', 'int', 1],
      ['version', 'int', 1],
      ['updated_by_user_id', 'text', 0],
      ['updated_by_credential_id', 'uuid', 0],
      ['created_at', 'ts', 1],
      ['updated_at', 'ts', 1],
    ],
  },
} as const satisfies Readonly<Record<string, LabTable>>
