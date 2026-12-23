import type { LabTable } from '#/lib/lab-api-surface'

export const TERM_LIST_LAB_TABLES = {
  term_lists: {
    summary:
      'Lab-wide lists of choices any field can use (species, tissue, cell line …). A field uses one through its choices source, `{ kind: "vocabulary", vocabularyId }`, where the id is the list’s `id`. `key` is the stable text id. Change them with `create_term_list`, `update_term_list` and `set_term_list_archived`.',
    scope: 'lab:read',
    columns: [
      ['id', 'uuid', 1],
      ['workspace_id', 'uuid', 1],
      ['key', 'text', 1],
      ['label', 'text', 1],
      ['description', 'text', 0],
      ['lifecycle', 'text', 1],
      ['created_at', 'ts', 1],
      ['updated_at', 'ts', 1],
    ],
  },
  term_list_terms: {
    summary:
      'The choices in a shared list. `key` is what a record stores and never changes; `ontology`, `short_form`, `iri` and `ontology_label` name the public term (NCBITaxon, UBERON, CL …) it stands for. Change them with `add_term`, `update_term` and `set_term_retired`.',
    scope: 'lab:read',
    columns: [
      ['id', 'uuid', 1],
      ['term_list_id', 'uuid', 1],
      ['workspace_id', 'uuid', 1],
      ['key', 'text', 1],
      ['label', 'text', 1],
      ['description', 'text', 0],
      ['display_order', 'int', 1],
      ['lifecycle', 'text', 1],
      ['ontology', 'text', 0],
      ['short_form', 'text', 0],
      ['iri', 'text', 0],
      ['ontology_label', 'text', 0],
      ['created_at', 'ts', 1],
      ['updated_at', 'ts', 1],
    ],
  },
} as const satisfies Readonly<Record<string, LabTable>>
