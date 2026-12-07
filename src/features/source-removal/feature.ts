import { defineFeature } from '../define'
import { SOURCE_REMOVAL_OPERATIONS } from './operations'
import {
  CONNECTOR_DELETE_TOOL,
  PARSER_DELETE_TOOL,
  PARSER_RETIRE_TOOL,
} from './cards'

export const feature = defineFeature({
  name: 'source-removal',
  operations: SOURCE_REMOVAL_OPERATIONS,
  assistantCardActions: {
    [PARSER_RETIRE_TOOL]: 'retire a parser version',
    [PARSER_DELETE_TOOL]: 'delete a parser',
    [CONNECTOR_DELETE_TOOL]: 'delete a connector',
  },
  eventLabels: {
    'parser.version.retired': 'A parser version is retired',
    'parser.deleted': 'A parser is deleted',
    'connector.deleted': 'A connector is deleted',
  },
})
