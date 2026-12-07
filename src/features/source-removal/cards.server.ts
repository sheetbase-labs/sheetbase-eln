import type { ProviderToolDef } from '#/lib/ai-providers/types'
import { NOTE, adminCard, fail } from '#/lib/assistant-admin-cards.server'
import { invalid, likeValue, toolDef } from '#/lib/assistant-lab-tools.server'
import type { LabToolContext } from '#/lib/assistant-lab-tools.server'
import { pick } from '#/lib/assistant-upkeep.server'
import type { Lookup } from '#/lib/assistant-upkeep.server'
import type { DataClient } from '#/lib/data-client'

import type { FeatureProposalOutcome, ToolArguments } from '../define.server'
import {
  CONNECTOR_DELETE_TOOL,
  PARSER_DELETE_TOOL,
  PARSER_RETIRE_TOOL,
  SOURCE_REMOVAL_PROPOSE_TOOL_NAMES,
  proposeConnectorDeleteSchema,
  proposeParserDeleteSchema,
  proposeParserRetireSchema,
} from './cards'
import type { SourceRemovalProposeToolName } from './cards'

const PARSERS = '/settings/workspace/instruments'
const INTEGRATIONS = '/settings/workspace/integrations'

export function isSourceRemovalProposalTool(
  name: string,
): name is SourceRemovalProposeToolName {
  return SOURCE_REMOVAL_PROPOSE_TOOL_NAMES.includes(name)
}

export function sourceRemovalProposalDefs(): ProviderToolDef[] {
  return [
    toolDef(
      PARSER_RETIRE_TOOL,
      `Propose retiring one version of a parser so it is never used for a new import. It keeps its approval. ${NOTE}`,
      proposeParserRetireSchema,
    ),
    toolDef(
      PARSER_DELETE_TOOL,
      `Propose deleting a parser and all its versions. Refused for built-in readers and for parsers files were imported with. Ask first if the person has not clearly said so. ${NOTE}`,
      proposeParserDeleteSchema,
    ),
    toolDef(
      CONNECTOR_DELETE_TOOL,
      `Propose deleting a connector with its runs and stored secrets. Refused when data was imported through it. Ask first if the person has not clearly said so. ${NOTE}`,
      proposeConnectorDeleteSchema,
    ),
  ]
}

interface ParserRow {
  id: string
  key: string
  name: string
  parser_versions: Array<{ id: string; version: number; status: string }>
}

async function findParser(
  client: DataClient,
  text: string,
): Promise<Lookup<ParserRow>> {
  const like = likeValue(text)

  const rows = await client.list<ParserRow>(
    'parsers',
    `?or=(key.ilike.${like},name.ilike.${like})&select=id,key,name,parser_versions(id,version,status)&order=name.asc&limit=6`,
  )

  const lower = text.trim().toLowerCase()

  return pick(
    rows,
    text,
    'parser',
    (row) => `${row.name} (${row.key})`,
    (row) => row.name.toLowerCase() === lower || row.key === lower,
  )
}

interface ConnectorRow {
  id: string
  key: string
  name: string
}

async function findConnector(
  client: DataClient,
  text: string,
): Promise<Lookup<ConnectorRow>> {
  const like = likeValue(text)

  const rows = await client.list<ConnectorRow>(
    'connectors',
    `?or=(key.ilike.${like},name.ilike.${like})&select=id,key,name&order=name.asc&limit=6`,
  )

  const lower = text.trim().toLowerCase()

  return pick(
    rows,
    text,
    'connector',
    (row) => `${row.name} (${row.key})`,
    (row) => row.name.toLowerCase() === lower || row.key === lower,
  )
}

export async function buildSourceRemovalProposal(
  name: SourceRemovalProposeToolName,
  args: ToolArguments,
  context: LabToolContext,
): Promise<FeatureProposalOutcome> {
  const { client, workspaceId } = context

  switch (name) {
    case PARSER_RETIRE_TOOL: {
      const parsed = proposeParserRetireSchema.safeParse(args)

      if (!parsed.success) return fail(invalid(parsed.error))
      const input = parsed.data
      const parser = await findParser(client, input.parser)

      if (!parser.ok) return fail(parser.message)

      const version = parser.value.parser_versions.find(
        (row) => row.version === input.version,
      )

      if (!version) {
        return fail(`${parser.value.name} has no version ${input.version}.`)
      }

      if (version.status === 'retired') {
        return fail(
          `${parser.value.name} v${version.version} is already retired.`,
        )
      }

      return adminCard(input, {
        tool: name,
        target: `${parser.value.name} v${version.version}`,
        deepLink: PARSERS,
        changes: [
          { label: 'Status', before: version.status, after: 'retired' },
        ],
        action: {
          kind: 'source_removal.retire_parser_version',
          params: { p_parser_version_id: version.id },
          openHref: PARSERS,
        },
      })
    }

    case PARSER_DELETE_TOOL: {
      const parsed = proposeParserDeleteSchema.safeParse(args)

      if (!parsed.success) return fail(invalid(parsed.error))
      const input = parsed.data
      const parser = await findParser(client, input.parser)

      if (!parser.ok) return fail(parser.message)

      return adminCard(input, {
        tool: name,
        target: `${parser.value.name} (${parser.value.key})`,
        deepLink: PARSERS,
        changes: [
          {
            label: 'Parser',
            before: `${parser.value.name}, ${parser.value.parser_versions.length} versions`,
            after: 'Deleted',
          },
        ],
        action: {
          kind: 'source_removal.delete_parser',
          params: { p_parser_id: parser.value.id },
          openHref: PARSERS,
        },
      })
    }

    case CONNECTOR_DELETE_TOOL: {
      const parsed = proposeConnectorDeleteSchema.safeParse(args)

      if (!parsed.success) return fail(invalid(parsed.error))
      const input = parsed.data
      const connector = await findConnector(client, input.connector)

      if (!connector.ok) return fail(connector.message)

      return adminCard(input, {
        tool: name,
        target: `${connector.value.name} (${connector.value.key})`,
        deepLink: `${INTEGRATIONS}/${connector.value.id}`,
        changes: [
          {
            label: 'Connector',
            before: connector.value.name,
            after: 'Deleted',
          },
        ],
        action: {
          kind: 'source_removal.delete_connector',
          params: {
            p_workspace_id: workspaceId,
            p_connector_id: connector.value.id,
          },
          openHref: INTEGRATIONS,
        },
      })
    }
  }
}
