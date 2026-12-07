import { z } from 'zod'

import type { RpcCardAction } from '#/lib/assistant-admin-cards'

export const PARSER_RETIRE_TOOL = 'sheetbase.parser.retire_version'
export const PARSER_DELETE_TOOL = 'sheetbase.parser.delete'
export const CONNECTOR_DELETE_TOOL = 'sheetbase.connector.delete'

export const SOURCE_REMOVAL_PROPOSE_TOOL_NAMES: readonly string[] = [
  PARSER_RETIRE_TOOL,
  PARSER_DELETE_TOOL,
  CONNECTOR_DELETE_TOOL,
]

export type SourceRemovalProposeToolName =
  | typeof PARSER_RETIRE_TOOL
  | typeof PARSER_DELETE_TOOL
  | typeof CONNECTOR_DELETE_TOOL

export const SOURCE_REMOVAL_RPC = {
  'source_removal.retire_parser_version': 'retire_parser_version',
  'source_removal.delete_parser': 'delete_parser',
  'source_removal.delete_connector': 'delete_connector',
} as const

export type SourceRemovalAction = RpcCardAction<keyof typeof SOURCE_REMOVAL_RPC>

const ACTIONS: ReadonlySet<string> = new Set(Object.keys(SOURCE_REMOVAL_RPC))

export function isSourceRemovalAction(action: {
  kind: string
}): action is SourceRemovalAction {
  return ACTIONS.has(action.kind)
}

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

export const proposeParserRetireSchema = z.strictObject({
  title,
  summary,
  parser: z.string().min(1).max(200).describe('The parser, by name or key.'),
  version: z.number().int().min(1).describe('The version number to retire.'),
})

export const proposeParserDeleteSchema = z.strictObject({
  title,
  summary,
  parser: z.string().min(1).max(200).describe('The parser, by name or key.'),
})

export const proposeConnectorDeleteSchema = z.strictObject({
  title,
  summary,
  connector: z
    .string()
    .min(1)
    .max(200)
    .describe('The connector, by name or key.'),
})
