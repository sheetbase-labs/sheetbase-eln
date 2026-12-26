import { sql } from 'drizzle-orm'

import { PEOPLE, PROCESS, inTransaction, required } from './design-operations'
import type { SeedStep } from './run'

type Db = Parameters<SeedStep['run']>[0]

export const VECTOR_LOT_MODEL = {
  key: 'vector_lot',
  name: 'Vector lot',
  prefix: 'VL',
  description:
    'One production run of a registered vector, with its release results.',
  fields: [
    { field_name: 'lot_number', label: 'Lot number', show_in_list: true },
    {
      field_name: 'titre_vg_per_ml',
      label: 'Titre (vg/mL)',
      logical_type: 'decimal',
      show_in_list: true,
    },
    {
      field_name: 'full_capsids_percent',
      label: 'Full capsids (%)',
      logical_type: 'decimal',
      show_in_list: true,
    },
    {
      field_name: 'endotoxin_eu_per_ml',
      label: 'Endotoxin (EU/mL)',
      logical_type: 'decimal',
    },
    {
      field_name: 'full_titre_vg_per_ml',
      label: 'Full capsid titre (vg/mL)',
      logical_type: 'decimal',
      show_in_list: true,
    },
    { field_name: 'produced_on', label: 'Produced', logical_type: 'date' },
    { field_name: 'stored_at', label: 'Stored at' },
  ],
} as const

const FULL_TITRE = {
  field: 'full_titre_vg_per_ml',
  formula: '=[titre_vg_per_ml]*[full_capsids_percent]/100',
  reason: 'Work out the full capsid titre from the two release results.',
} as const

/**
 * The model's second version works the full titre out instead of asking for it.
 * Gareth drafts it and Mei approves it, as the lab's own rule needs. It comes
 * before the lots, which keep the version they were made with.
 */
export async function seedVectorLotModel(db: Db): Promise<void> {
  const done = await db.execute(sql`
    select 1 from api.record_models
     where workspace_id = ${PROCESS} and key = ${VECTOR_LOT_MODEL.key}`)

  if (done.rows.length) return

  const { version, request } = await inTransaction(
    db,
    PEOPLE.gareth,
    async (client) => {
      await client.query(
        'select api.create_starter_model($1,$2,$3,$4,$5::jsonb,false)',
        [
          VECTOR_LOT_MODEL.key,
          VECTOR_LOT_MODEL.name,
          VECTOR_LOT_MODEL.prefix,
          VECTOR_LOT_MODEL.description,
          JSON.stringify(VECTOR_LOT_MODEL.fields),
        ],
      )

      const drafted = await client.query<{ id: string }>(
        `select (api.create_record_model_version(id, $1)).id
           from api.record_models where workspace_id = $2 and key = $3`,
        [FULL_TITRE.reason, PROCESS, VECTOR_LOT_MODEL.key],
      )

      const draft = required(drafted.rows.at(0), 'vector lot draft').id

      const edited = await client.query<{ revision: string }>(
        `select (api.replace_record_model_version_definition(v.id, v.revision,
                  jsonb_build_object('fields', (
                    select jsonb_agg(
                             case when f->>'field_name' = $2
                                  then jsonb_set(jsonb_strip_nulls(f), '{validation}', jsonb_build_object('formula', $3::text))
                                  else jsonb_strip_nulls(f) end order by n)
                      from jsonb_array_elements(v.definition->'fields') with ordinality x(f, n))),
                  $4)).revision
           from api.record_model_versions v where v.id = $1`,
        [draft, FULL_TITRE.field, FULL_TITRE.formula, FULL_TITRE.reason],
      )

      const submitted = await client.query<{ id: string }>(
        `select id from api.submit_approval_request($1,'record_model_version',$2,
           array['reviewer'],$3,true,1,$4)`,
        [
          PROCESS,
          draft,
          FULL_TITRE.reason,
          required(edited.rows.at(0), 'vector lot revision').revision,
        ],
      )

      return {
        version: draft,
        request: required(submitted.rows.at(0), 'vector lot approval').id,
      }
    },
  )

  await inTransaction(db, PEOPLE.mei, (client) =>
    client.query('select api.approve_approval_request($1,$2)', [
      request,
      'The formula matches how we report full titre.',
    ]),
  )
  await inTransaction(db, PEOPLE.gareth, (client) =>
    client.query('select api.publish_record_model_version($1)', [version]),
  )
}
