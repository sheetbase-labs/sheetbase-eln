import { z } from 'zod'

import type { DataClient } from './data-client'
import type { FieldOption } from './field-definition'
import type { JsonObject } from './workspace-admin'

const termSchema = z.object({
  id: z.string(),
  key: z.string(),
  label: z.string(),
  description: z.string().nullable().catch(null),
  lifecycle: z.enum(['active', 'retired']).catch('active'),
  ontology: z.string().nullable().catch(null),
  shortForm: z.string().nullable().catch(null),
  iri: z.string().nullable().catch(null),
  ontologyLabel: z.string().nullable().catch(null),
})

const termListSchema = z.object({
  id: z.string(),
  key: z.string(),
  label: z.string(),
  description: z.string().nullable().catch(null),
  lifecycle: z.enum(['active', 'archived']).catch('active'),
  terms: z.array(termSchema).catch([]),
})

export type SharedTerm = z.infer<typeof termSchema>

export type SharedTermList = z.infer<typeof termListSchema>

const createdSchema = z.object({ id: z.string(), key: z.string() })

const done = (): void => undefined

export const termListKeys = {
  all: (workspaceId: string) => ['term-lists', workspaceId] as const,
}

export async function fetchTermLists(
  client: Pick<DataClient, 'rpc'>,
  workspaceId: string,
  includeArchived = false,
): Promise<SharedTermList[]> {
  const raw = await client.rpc<unknown[]>('list_term_lists', {
    p_workspace_id: workspaceId,
    p_include_archived: includeArchived,
  })

  return (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const parsed = termListSchema.safeParse(item)

    return parsed.success ? [parsed.data] : []
  })
}

/** A stable list or term key from a name: `Cell line` becomes `cell-line`. */
export function keyFromLabel(label: string): string {
  return label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

export const LIST_KEY_PATTERN = /^[a-z][a-z0-9_-]{0,59}$/

export interface TermInput {
  key: string
  label: string
  description: string
  ontology: string
  iri: string
  shortForm: string
  ontologyLabel: string
}

export const EMPTY_TERM_INPUT: TermInput = {
  key: '',
  label: '',
  description: '',
  ontology: '',
  iri: '',
  shortForm: '',
  ontologyLabel: '',
}

export function inputFromTerm(term: SharedTerm): TermInput {
  return {
    key: term.key,
    label: term.label,
    description: term.description ?? '',
    ontology: term.ontology ?? '',
    iri: term.iri ?? '',
    shortForm: term.shortForm ?? '',
    ontologyLabel: term.ontologyLabel ?? '',
  }
}

export type TermProblem =
  | 'key'
  | 'label'
  | 'publicTermIncomplete'
  | 'publicTermSource'
  | 'publicTermIri'

/** What is wrong with a term as typed, or null when it can be saved. */
export function termProblem(
  input: TermInput,
  isNew: boolean,
): TermProblem | null {
  if (isNew && (input.key.trim().length === 0 || input.key.length > 100))
    return 'key'

  if (input.label.trim().length === 0 || input.label.length > 200)
    return 'label'

  const hasSource = input.ontology.trim() !== ''
  const hasIri = input.iri.trim() !== ''

  if (hasSource !== hasIri) return 'publicTermIncomplete'

  if (hasSource && !/^[a-z][a-z0-9_-]{0,39}$/i.test(input.ontology.trim()))
    return 'publicTermSource'

  if (hasIri && !/^https?:\/\/\S+$/.test(input.iri.trim()))
    return 'publicTermIri'

  return null
}

function put(out: JsonObject, name: string, value: string): void {
  const text = value.trim()

  if (text !== '') out[name] = text
}

export function addTerm(
  client: DataClient,
  listId: string,
  input: TermInput,
): Promise<void> {
  const args: JsonObject = {
    p_list_id: listId,
    p_key: input.key.trim(),
    p_label: input.label.trim(),
  }

  put(args, 'p_description', input.description)
  put(args, 'p_ontology', input.ontology)
  put(args, 'p_iri', input.iri)
  put(args, 'p_short_form', input.shortForm)
  put(args, 'p_ontology_label', input.ontologyLabel)

  return client.rpc('add_term', args).then(done)
}

export function updateTerm(
  client: DataClient,
  termId: string,
  before: SharedTerm,
  input: TermInput,
): Promise<void> {
  const args: JsonObject = {
    p_term_id: termId,
    p_label: input.label.trim(),
    p_description: input.description.trim(),
  }

  if (input.iri.trim() === '' && before.iri !== null) {
    args.p_clear_ontology = true
  } else if (input.iri.trim() !== '') {
    put(args, 'p_ontology', input.ontology)
    put(args, 'p_iri', input.iri)
    args.p_short_form = input.shortForm.trim()
    args.p_ontology_label = input.ontologyLabel.trim()
  }

  return client.rpc('update_term', args).then(done)
}

export function setTermRetired(
  client: DataClient,
  termId: string,
  retired: boolean,
): Promise<void> {
  return client
    .rpc('set_term_retired', {
      p_term_id: termId,
      p_retired: retired,
    })
    .then(done)
}

export function createTermList(
  client: DataClient,
  input: { key: string; label: string; description: string },
): Promise<void> {
  const args: JsonObject = {
    p_key: input.key.trim(),
    p_label: input.label.trim(),
  }

  put(args, 'p_description', input.description)

  return client.rpc('create_term_list', args).then(done)
}

export function updateTermList(
  client: DataClient,
  listId: string,
  input: { label: string; description: string },
): Promise<void> {
  return client
    .rpc('update_term_list', {
      p_list_id: listId,
      p_label: input.label.trim(),
      p_description: input.description.trim(),
    })
    .then(done)
}

export function setTermListArchived(
  client: DataClient,
  listId: string,
  archived: boolean,
): Promise<void> {
  return client
    .rpc('set_term_list_archived', {
      p_list_id: listId,
      p_archived: archived,
    })
    .then(done)
}

export function createTermListFromField(
  client: DataClient,
  input: { definitionId: string; key: string; label: string },
): Promise<{ id: string; key: string }> {
  return client
    .rpc('create_term_list_from_options', {
      p_definition_id: input.definitionId,
      p_key: input.key,
      p_label: input.label,
    })
    .then((row) => createdSchema.parse(row))
}

/**
 * The choices of a dataset or sheet column that uses a shared list: the list's
 * terms as options whose ids are the term ids, so a stored value means the
 * same term in every version, plus the link back to the list.
 */
type ColumnOption = {
  id: string
  key: string
  label: string
  displayOrder: number
  lifecycle: 'active' | 'retired'
}

export type ColumnCategory = {
  kind: 'embedded'
  vocabularyId: string
  options: ColumnOption[]
}

export function columnCategoryFromList(list: SharedTermList): ColumnCategory {
  return {
    kind: 'embedded',
    vocabularyId: list.id,
    options: list.terms.map((term, index) => ({
      id: term.id,
      key: term.key,
      label: term.label,
      displayOrder: index + 1,
      lifecycle: term.lifecycle,
    })),
  }
}

/** Whether a column's options are the list's current terms. */
export function columnMatchesList(
  list: SharedTermList,
  options: readonly Pick<FieldOption, 'id' | 'label' | 'lifecycle'>[],
): boolean {
  const wanted = columnCategoryFromList(list).options

  return (
    wanted.length === options.length &&
    options.every((have, index) => {
      const want = wanted[index]

      return (
        have.id === want.id &&
        have.label === want.label &&
        have.lifecycle === want.lifecycle
      )
    })
  )
}
