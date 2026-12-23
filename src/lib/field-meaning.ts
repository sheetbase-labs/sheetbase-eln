import { z } from 'zod'

import type { DataClient } from '#/lib/data-client'

/**
 * What a field means, in one shape for everything that sends data out: the
 * lake, SQL comments, the Python SDK, lineage, data contracts and exports.
 * Built by `list_field_meanings`, so each place reads the same thing.
 */

const termSchema = z.object({
  id: z.string().nullable().catch(null),
  key: z.string(),
  label: z.string(),
  description: z.string().nullable().catch(null),
  lifecycle: z.enum(['active', 'retired']).catch('active'),
  ontology: z.string().nullable().catch(null),
  shortForm: z.string().nullable().catch(null),
  iri: z.string().nullable().catch(null),
  ontologyLabel: z.string().nullable().catch(null),
})

const fieldMeaningSchema = z.object({
  source: z.enum(['model', 'schema', 'definition']),
  sourceId: z.string(),
  sourceLabel: z.string(),
  fieldKey: z.string(),
  fieldId: z.string().nullable().catch(null),
  label: z.string(),
  description: z.string().nullable().catch(null),
  logicalType: z.string(),
  unit: z
    .object({
      text: z.string(),
      ucum: z.string().nullable().catch(null),
      quantity: z.string().nullable().catch(null),
    })
    .nullable()
    .catch(null),
  termList: z
    .object({ id: z.string(), key: z.string(), label: z.string() })
    .nullable()
    .catch(null),
  terms: z.array(termSchema).catch([]),
  ontology: z
    .array(
      z.object({
        ontology: z.string(),
        iri: z.string(),
        label: z.string(),
        shortForm: z.string().nullable().catch(null),
      }),
    )
    .catch([]),
})

export type FieldMeaning = z.infer<typeof fieldMeaningSchema>

export type FieldMeaningTerm = z.infer<typeof termSchema>

/** Every field of every record model, dataset schema and sheet definition. */
export async function readFieldMeanings(
  client: Pick<DataClient, 'rpc'>,
  workspaceId: string,
): Promise<FieldMeaning[]> {
  const raw = await client.rpc<unknown[]>('list_field_meanings', {
    p_workspace_id: workspaceId,
  })

  return (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const parsed = fieldMeaningSchema.safeParse(item)

    return parsed.success ? [parsed.data] : []
  })
}

/** The terms a person may pick today (retired ones stay valid where stored). */
export function activeTerms(meaning: FieldMeaning): FieldMeaningTerm[] {
  return meaning.terms.filter((term) => term.lifecycle === 'active')
}

/**
 * One line that says what a column holds, for a SQL `COMMENT`, a column
 * description or a data contract: the description, then the unit with its
 * UCUM code, then the public terms the field or its list is linked to.
 */
export function describeFieldMeaning(meaning: FieldMeaning): string {
  const parts: string[] = []

  if (meaning.description) parts.push(meaning.description)

  if (meaning.unit) {
    parts.push(
      meaning.unit.ucum
        ? `Unit: ${meaning.unit.text} (UCUM ${meaning.unit.ucum}).`
        : `Unit: ${meaning.unit.text}.`,
    )
  }

  if (meaning.termList) parts.push(`Choices: ${meaning.termList.label}.`)

  const linked = meaning.ontology.map((term) => `${term.label} (${term.iri})`)

  if (linked.length > 0) parts.push(`Means: ${linked.join(', ')}.`)

  return parts.join(' ')
}
