import { defineOperations, input } from '#/lib/operations/descriptor'

import {
  CONNECTOR_DELETE_TOOL,
  PARSER_DELETE_TOOL,
  PARSER_RETIRE_TOOL,
} from './cards'

export const SOURCE_REMOVAL_OPERATIONS = defineOperations([
  {
    name: 'retire_parser_version',
    label: 'Retire a parser version',
    summary: 'Retire a parser version',
    description:
      'Takes a parser version out of use. It keeps its approval so past imports stay explainable, and is never picked for a new import. Needs permission to approve parsers. Returns the version. Sends `parser.version.retired`.',
    kind: 'write',
    inputs: [input('p_parser_version_id', 'uuid')],
    result: 'row:parser_versions',
    assistant: { tool: PARSER_RETIRE_TOOL },
    pipeline: {},
    events: [
      {
        name: 'parser.version.retired',
        family: 'import',
        summary: 'A parser version was retired.',
        producer: {
          entityType: 'parser_version',
          operation: 'update',
          when: { key: 'status', equals: 'retired' },
        },
      },
    ],
  },
  {
    name: 'delete_parser',
    label: 'Delete a parser',
    summary: 'Delete a parser',
    description:
      'Deletes a parser you added and every version of it. Refused for the built-in readers and for any parser that files were imported with. Needs permission to approve parsers. Sends `parser.deleted`.',
    kind: 'write',
    inputs: [input('p_parser_id', 'uuid')],
    assistant: { tool: PARSER_DELETE_TOOL },
    pipeline: {},
    events: [
      {
        name: 'parser.deleted',
        family: 'import',
        summary: 'A parser was deleted.',
        producer: { entityType: 'parser', operation: 'delete' },
      },
    ],
  },
  {
    name: 'delete_connector',
    label: 'Delete a connector',
    summary: 'Delete a connector',
    description:
      'Deletes a connector with its runs and sealed secrets. Refused when data was imported through it; archive it instead. Needs integrations access. Sends `connector.deleted`.',
    kind: 'write',
    inputs: [input('p_workspace_id', 'uuid'), input('p_connector_id', 'uuid')],
    assistant: { tool: CONNECTOR_DELETE_TOOL },
    pipeline: {},
    events: [
      {
        name: 'connector.deleted',
        family: 'import',
        summary: 'A connector was deleted.',
        producer: { entityType: 'connector', operation: 'delete' },
      },
    ],
  },
])
