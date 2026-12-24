# Shared term lists and what fields mean

A lab can keep lab-wide lists of choices (species, tissue, cell line …) that any
choice field can use, and link each term to the public scientific term it
stands for (NCBITaxon, UBERON, CL …). They are in **Settings** (Term lists), for
people who may edit the schema (owners, admins and stewards), and on every other
surface: the assistant, MCP, the API and Python SDK, pipelines and webhooks (see
[lab-api.md](lab-api.md) for scopes and how tokens work). Writes need the
`schema:write` scope.

## Lists and terms

Read them from `term_lists` and `term_list_terms`, or all at once with
`list_term_lists`.

A list has a stable text `key` (unique in the workspace) and a `label`. A term
has a stable text `key` (unique in its list) that is **what a record stores**,
so it never changes; its `label` is what people see. A term can name one public
term: `ontology` (the source, such as `ncbitaxon`), `iri` (its web address),
and optionally `short_form` (such as `NCBITaxon_9606`) and `ontology_label`
(its name there). The source and address come together or not at all.

A field uses a list through its choices source: `{ "kind": "vocabulary",
"vocabularyId": "<term_lists.id>" }`.

Archiving a list hides it from new fields; fields that use it keep it. Retiring
a term stops offering it for new values; records that hold it keep it.

### `create_term_list`

Add a list: `p_key`, `p_label`, optional `p_description`. Sends
`term_list.created`.

### `update_term_list`

Change a list's name or description. Sends `term_list.updated`.

### `set_term_list_archived`

Archive a list, or restore it with `p_archived` false. Sends
`term_list.updated`.

### `add_term`

Add a term: `p_list_id`, `p_key`, `p_label`, optional `p_description`,
`p_ontology` with `p_iri`, `p_short_form`, `p_ontology_label`, `p_display_order`.
Sends `term.added`.

### `update_term`

Change a term's name, description, order or public term. `p_clear_ontology`
true removes the public term. Sends `term.updated`.

### `set_term_retired`

Retire a term, or offer it again with `p_retired` false. Sends `term.updated`.

### `create_term_list_from_options`

Copies a choice field's own options into a new shared list with the same keys, so no stored value changes. Pass `p_definition_id`, `p_key`, `p_label` and optionally `p_description`. It returns the new list's `id` and `key`. Moving the field itself onto the list is a model draft change: set its `category_source` to `{"kind":"vocabulary","vocabularyId":"<list id>"}` and publish. Terms added or changed later reach the field's options automatically.

## What fields mean

### `list_field_meanings`

One item per field of every record model, dataset schema and sheet definition:

```json
{
  "source": "model",
  "sourceId": "sample",
  "sourceLabel": "Sample",
  "fieldKey": "concentration",
  "label": "Concentration",
  "description": "Measured by A280.",
  "logicalType": "decimal",
  "unit": { "text": "µg/mL", "ucum": "ug/mL", "quantity": null },
  "termList": null,
  "terms": [],
  "ontology": []
}
```

`unit.ucum` is the UCUM code the lab gave the unit, else the built-in one (null
when neither is known). `termList` is the shared list the field uses, and
`terms` its choices, each with any public term. `ontology` holds the public
terms linked to the field itself. The lake, SQL comments, exports and the SDK
read this, so a field means the same everywhere.

## Dataset and sheet columns

A choice column in a dataset schema or sheet definition can use a shared list:
its `category` is `{"kind":"embedded","vocabularyId":"<list id>","options":[…]}`.
Each option's `id` is the term's id, so a stored value means the same term in
every version. The options are pinned when the column is set up, so a published
version keeps the choices it was published with; a draft can refresh them from
the list. Field meanings report the list and its terms for these columns too.

### Changing a column's list

A column can be pointed at another list, or back to choices of its own, while
its sheet layout version or dataset schema is a draft. Use the operations that
already write drafts (`update_sheet_definition_draft`,
`create_sheet_definition_version`, `retarget_notebook_template_sheet_placement`,
and the dataset schema draft operations): send the column with the new
`category`. Keep every option the column had that the list lacks, with
`lifecycle: "retired"`, so a value stored against it still reads as what it was.
The assistant's `sheetbase.template.set_sheet_column_list` card does this for a
template's sheet, and `sheetbase.template.add_sheet_column` takes a `list` for a
choice column. The Python SDK and MCP expose the same draft operations.
