import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

export const PLUGIN_STORE_READ_TOOL = 'sheetbase.plugin_store.read'
export const PLUGIN_STORE_SET_TOOL = 'sheetbase.plugin_store.set'
export const PLUGIN_STORE_DELETE_TOOL = 'sheetbase.plugin_store.delete'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
): OperationInput => ({ ...input(name, type, required), description })

const DOCS = 'plugin-store-api.md'

const PLUGIN = () =>
  note('p_plugin', 'text', 'The plugin’s key, from `extensions`.')

const KEY = () =>
  note(
    'p_key',
    'text',
    'What the value is kept under: 1-200 letters, digits or `_ . : / -`.',
  )

export const PLUGIN_STORE_OPERATIONS = defineOperations([
  {
    name: 'set_plugin_store_value',
    label: 'Keep a value for a plugin',
    summary: 'Set one value in a plugin’s store',
    description:
      'Keeps a value (any JSON, up to 64 KB) for a plugin under a key, for the whole lab. Setting the same value again changes nothing, so a retry is safe. A plugin keeps at most 1,000 keys and 5 MB. `p_expected_version` makes it a compare-and-set: the `version` you read, or 0 for "only if nothing is there yet"; if the value changed since, it is refused (40001). The plugin has to be installed and switched on. Anyone who can write can set one; a plugin that calls this from its own code is kept to its own key by Sheetbase. Returns the entry. Sends `plugin_store.set`.',
    kind: 'write',
    scope: 'lab:write',
    inputs: [
      PLUGIN(),
      KEY(),
      note('p_value', 'json', 'The value: any JSON, up to 64 KB.'),
      note(
        'p_expected_version',
        'int',
        'Only set it if the entry is still at this `version` (0: only if nothing is there).',
        false,
      ),
    ],
    result: 'row:plugin_store',
    assistant: { tool: PLUGIN_STORE_SET_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'delete_plugin_store_value',
    label: 'Remove a value from a plugin’s store',
    summary: 'Remove one value from a plugin’s store',
    description:
      'Removes one value a plugin kept. Removing one that is not there changes nothing and returns null. Returns the removed entry. Sends `plugin_store.deleted`.',
    kind: 'write',
    scope: 'lab:write',
    inputs: [PLUGIN(), KEY()],
    result: 'row:plugin_store',
    assistant: { tool: PLUGIN_STORE_DELETE_TOOL },
    pipeline: {},
    docsPage: DOCS,
  },
])
