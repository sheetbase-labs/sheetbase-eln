import { defineOperations, input } from '#/lib/operations/descriptor'
import type { OperationInput } from '#/lib/operations/descriptor'

const note = (
  name: string,
  type: OperationInput['type'],
  description: string,
  required = true,
  nullable = false,
): OperationInput => ({ ...input(name, type, required, nullable), description })

const DOCS = 'vocabulary-api.md'

const UNIT_ID = () =>
  note('p_unit_id', 'uuid', 'The unit, from `workspace_units`.')

const TYPE_ID = () =>
  note('p_type_id', 'uuid', 'The type, from `storage_unit_types`.')

export const VOCABULARY_OPERATIONS = defineOperations([
  {
    name: 'create_workspace_unit',
    label: 'Add a unit',
    summary: 'Add a unit of your own',
    description:
      'Adds a unit the built-in table lacks, such as a `vial` or a `plate`. `p_ucum` gives its public UCUM code, if it has one. It belongs to a kind (`p_dimension`: an existing one such as `mass`, or a new one) and converts to that kind’s base as `value * p_factor / p_divisor`. Its symbol and aliases can’t be a built-in unit or another of yours. Values typed in it then convert like any other unit. Needs to edit the schema. Returns the unit. Sends `unit.created`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      note('p_symbol', 'text', 'How it is written, such as `vial`.'),
      note('p_dimension', 'text', 'Its kind, such as `mass` or `count`.'),
      note('p_factor', 'num', 'How many of the kind’s base unit one is.'),
      note('p_aliases', 'text[]', 'Other spellings.', false),
      note('p_divisor', 'num', 'Divides the factor. Default 1.', false),
      note(
        'p_ucum',
        'text',
        'The unit’s UCUM code, such as `mg/mL`, so the unit means the same thing in exports.',
        false,
      ),
    ],
    result: 'row:workspace_units',
    assistant: { tool: 'sheetbase.unit.create' },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'update_workspace_unit',
    label: 'Change a unit',
    summary: 'Change a unit you added',
    description:
      'Changes the symbol, aliases, kind or factor of a unit you added. Leave out what stays. Values already stored keep their number and unit text; they convert by the new factor. Needs to edit the schema. Returns the unit. Sends `unit.updated`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      UNIT_ID(),
      note('p_symbol', 'text', 'A new symbol.', false),
      note('p_dimension', 'text', 'A new kind.', false),
      note('p_factor', 'num', 'A new factor.', false),
      note('p_aliases', 'text[]', 'The whole new list of spellings.', false),
      note('p_divisor', 'num', 'A new divisor.', false),
      note(
        'p_ucum',
        'text',
        'A new UCUM code. Empty text removes it; leave out to keep it.',
        false,
      ),
    ],
    result: 'row:workspace_units',
    assistant: { tool: 'sheetbase.unit.update' },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'delete_workspace_unit',
    label: 'Delete a unit',
    summary: 'Delete a unit you added',
    description:
      'Deletes a unit you added. Values already stored in it keep their text and stop converting. Built-in units can’t be deleted. Needs to edit the schema. Returns the unit. Sends `unit.deleted`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [UNIT_ID()],
    result: 'row:workspace_units',
    assistant: { tool: 'sheetbase.unit.delete' },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'create_storage_unit_type',
    label: 'Add a storage unit type',
    summary: 'Add a kind of storage unit',
    description:
      'Adds a kind of storage unit beyond the built-in freezer, fridge, cryo, incubator, ambient, dewar and cabinet, such as a vapour tank. `p_key` is what a storage unit’s `unit_type` holds. Needs to edit the schema. Returns the type. Sends `storage_unit_type.created`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [
      note(
        'p_key',
        'text',
        'Lower-case letters, digits, `-` and `_`, starting with a letter.',
      ),
      note('p_label', 'text', 'What people see, such as `Vapour tank`.'),
    ],
    result: 'row:storage_unit_types',
    assistant: { tool: 'sheetbase.storage_unit_type.create' },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'rename_storage_unit_type',
    label: 'Rename a storage unit type',
    summary: 'Rename a kind of storage unit',
    description:
      'Changes the name people see for a kind of storage unit you added. The key stays, so storage units keep their type. Needs to edit the schema. Returns the type. Sends `storage_unit_type.updated`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [TYPE_ID(), note('p_label', 'text', 'The new name.')],
    result: 'row:storage_unit_types',
    assistant: { tool: 'sheetbase.storage_unit_type.rename' },
    pipeline: {},
    docsPage: DOCS,
  },
  {
    name: 'delete_storage_unit_type',
    label: 'Delete a storage unit type',
    summary: 'Delete a kind of storage unit',
    description:
      'Deletes a kind of storage unit you added. Refused while any storage unit still has that type. Built-in types can’t be deleted. Needs to edit the schema. Returns the type. Sends `storage_unit_type.deleted`.',
    kind: 'write',
    scope: 'schema:write',
    inputs: [TYPE_ID()],
    result: 'row:storage_unit_types',
    assistant: { tool: 'sheetbase.storage_unit_type.delete' },
    pipeline: {},
    docsPage: DOCS,
  },
])
