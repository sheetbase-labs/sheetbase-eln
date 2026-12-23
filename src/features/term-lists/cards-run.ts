import type { DataClient } from '#/lib/data-client'
import type { JsonObject } from '#/lib/workspace-admin'

import type { FeatureActionResult } from '../define'
import type { TermListAction } from './cards'

const PAGE = '/settings/lab/term-lists'

type Optional = Record<string, string | boolean | null | undefined>

// Leaves out what the card did not set, so the call changes only that.
function params(base: JsonObject, optional: Optional): JsonObject {
  const out: JsonObject = { ...base }

  for (const [name, value] of Object.entries(optional)) {
    if (value !== null && value !== undefined) out[name] = value
  }

  return out
}

export async function runTermListAction(
  client: DataClient,
  action: TermListAction,
): Promise<FeatureActionResult | undefined> {
  switch (action.kind) {
    case 'term_list.create':
      await client.rpc(
        'create_term_list',
        params(
          { p_key: action.key, p_label: action.label },
          { p_description: action.description },
        ),
      )

      return { openHref: PAGE }
    case 'term_list.update':
      await client.rpc(
        'update_term_list',
        params(
          { p_list_id: action.listId },
          { p_label: action.label, p_description: action.description },
        ),
      )

      return { openHref: PAGE }
    case 'term_list.from_field':
      await client.rpc(
        'create_term_list_from_options',
        params(
          {
            p_definition_id: action.definitionId,
            p_key: action.key,
            p_label: action.label,
          },
          { p_description: action.description },
        ),
      )

      return { openHref: PAGE }
    case 'term_list.archive':
      await client.rpc('set_term_list_archived', {
        p_list_id: action.listId,
        p_archived: action.archived,
      })

      return { openHref: PAGE }
    case 'term.add':
      await client.rpc(
        'add_term',
        params(
          {
            p_list_id: action.listId,
            p_key: action.key,
            p_label: action.label,
          },
          {
            p_description: action.description,
            p_ontology: action.ontology,
            p_iri: action.iri,
            p_short_form: action.shortForm,
            p_ontology_label: action.ontologyLabel,
          },
        ),
      )

      return { openHref: PAGE }
    case 'term.update':
      await client.rpc(
        'update_term',
        params(
          { p_term_id: action.termId },
          {
            p_label: action.label,
            p_description: action.description,
            p_ontology: action.ontology,
            p_iri: action.iri,
            p_short_form: action.shortForm,
            p_ontology_label: action.ontologyLabel,
            p_clear_ontology: action.clearOntology ? true : null,
          },
        ),
      )

      return { openHref: PAGE }
    case 'term.retire':
      await client.rpc('set_term_retired', {
        p_term_id: action.termId,
        p_retired: action.retired,
      })

      return { openHref: PAGE }
  }
}
