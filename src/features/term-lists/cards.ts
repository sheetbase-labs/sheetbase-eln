import { z } from 'zod'

import { assistantToolsFrom } from '#/lib/operations/descriptor'

import type {
  TERM_ADD_TOOL,
  TERM_LIST_FROM_FIELD_TOOL,
  TERM_LIST_ARCHIVE_TOOL,
  TERM_LIST_CREATE_TOOL,
  TERM_LIST_UPDATE_TOOL,
  TERM_RETIRE_TOOL,
  TERM_UPDATE_TOOL,
} from './operations'
import { TERM_LIST_OPERATIONS } from './operations'

export const TERM_LIST_PROPOSE_TOOL_NAMES: readonly string[] =
  assistantToolsFrom(TERM_LIST_OPERATIONS, 'propose')

export type TermListProposeToolName =
  | typeof TERM_LIST_CREATE_TOOL
  | typeof TERM_LIST_FROM_FIELD_TOOL
  | typeof TERM_LIST_UPDATE_TOOL
  | typeof TERM_LIST_ARCHIVE_TOOL
  | typeof TERM_ADD_TOOL
  | typeof TERM_UPDATE_TOOL
  | typeof TERM_RETIRE_TOOL

const title = z.string().min(1).max(120)
const summary = z.string().min(1).max(400)

const listRef = z
  .string()
  .min(1)
  .max(120)
  .describe('The shared list, by its name or key.')

const termRef = z
  .string()
  .min(1)
  .max(200)
  .describe('The term, by its name or key.')

const publicTerm = {
  ontology: z
    .string()
    .regex(/^[a-z][a-z0-9_-]{0,39}$/)
    .optional()
    .describe('The public source, such as ncbitaxon, uberon or cl.'),
  iri: z
    .string()
    .url()
    .max(500)
    .optional()
    .describe('The public term’s web address. Needs ontology.'),
  shortForm: z
    .string()
    .max(100)
    .optional()
    .describe('Its id there, such as NCBITaxon_9606.'),
  ontologyLabel: z
    .string()
    .max(300)
    .optional()
    .describe('Its name there, such as Homo sapiens.'),
}

export const proposeTermListCreateSchema = z.strictObject({
  title,
  summary,
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_-]{0,59}$/)
    .describe('A stable id: lower-case letters, digits, - and _.'),
  label: z.string().min(1).max(120).describe('What people see.'),
  description: z.string().max(1000).optional(),
})

export const proposeTermListFromFieldSchema = z.strictObject({
  title,
  summary,
  model: z
    .string()
    .min(1)
    .max(80)
    .describe('The record type the field belongs to, by its key.'),
  field: z
    .string()
    .min(1)
    .max(80)
    .describe('The field with choices, by its key or name.'),
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_-]{0,59}$/)
    .describe('A stable id for the list: lower-case letters, digits, - and _.'),
  label: z.string().min(1).max(120).describe('What people see.'),
  description: z.string().max(1000).optional(),
})

export const proposeTermListUpdateSchema = z.strictObject({
  title,
  summary,
  list: listRef,
  label: z.string().min(1).max(120).optional(),
  description: z.string().max(1000).optional(),
})

export const proposeTermListArchiveSchema = z.strictObject({
  title,
  summary,
  list: listRef,
  archived: z
    .boolean()
    .optional()
    .describe('True to archive (default), false to restore.'),
})

export const proposeTermAddSchema = z.strictObject({
  title,
  summary,
  list: listRef,
  key: z
    .string()
    .min(1)
    .max(100)
    .describe('What a record stores. Never changes.'),
  label: z.string().min(1).max(200).describe('What people see.'),
  description: z.string().max(1000).optional(),
  ...publicTerm,
})

export const proposeTermUpdateSchema = z.strictObject({
  title,
  summary,
  list: listRef,
  term: termRef,
  label: z.string().min(1).max(200).optional(),
  description: z.string().max(1000).optional(),
  clearOntology: z
    .boolean()
    .optional()
    .describe('True removes the public term.'),
  ...publicTerm,
})

export const proposeTermRetireSchema = z.strictObject({
  title,
  summary,
  list: listRef,
  term: termRef,
  retired: z
    .boolean()
    .optional()
    .describe('True to retire (default), false to offer it again.'),
})

export type TermListAction =
  | {
      kind: 'term_list.create'
      key: string
      label: string
      description: string | null
    }
  | {
      kind: 'term_list.update'
      listId: string
      label: string | null
      description: string | null
    }
  | {
      kind: 'term_list.from_field'
      definitionId: string
      key: string
      label: string
      description: string | null
    }
  | { kind: 'term_list.archive'; listId: string; archived: boolean }
  | {
      kind: 'term.add'
      listId: string
      key: string
      label: string
      description: string | null
      ontology: string | null
      iri: string | null
      shortForm: string | null
      ontologyLabel: string | null
    }
  | {
      kind: 'term.update'
      termId: string
      label: string | null
      description: string | null
      ontology: string | null
      iri: string | null
      shortForm: string | null
      ontologyLabel: string | null
      clearOntology: boolean
    }
  | { kind: 'term.retire'; termId: string; retired: boolean }

const KINDS: readonly string[] = [
  'term_list.create',
  'term_list.update',
  'term_list.from_field',
  'term_list.archive',
  'term.add',
  'term.update',
  'term.retire',
]

export function isTermListAction(action: {
  kind: string
}): action is TermListAction {
  return KINDS.includes(action.kind)
}
