import { sql } from 'drizzle-orm'
import { Molecule } from 'openchemlib'

import { COMPOUND_STARTER } from '#/lib/compound-starter'
import { withDesignClaims } from './claims'
import type { SeedStep } from './run'

type Db = Parameters<SeedStep['run']>[0]

const PROCESS = '00000000-0000-4000-8000-000000000300'
const GARETH = '00000000-0000-4000-8000-000000000310'
const PLUGIN = 'chemistry'

// A small 4-anilinoquinazoline series, so the SAR table has a core to find and
// a measurement to shade. The IC50 and solubility numbers are illustrative.
export const COMPOUNDS: ReadonlyArray<{
  title: string
  smiles: string
  ic50: number
  solubility: number
}> = [
  {
    title: 'QZ-001 anilinoquinazoline',
    smiles: 'c1ccc(Nc2ncnc3ccccc23)cc1',
    ic50: 4200,
    solubility: 180,
  },
  {
    title: 'QZ-002 3-chloro',
    smiles: 'Clc1cccc(Nc2ncnc3ccccc23)c1',
    ic50: 310,
    solubility: 95,
  },
  {
    title: 'QZ-003 3-bromo',
    smiles: 'Brc1cccc(Nc2ncnc3ccccc23)c1',
    ic50: 150,
    solubility: 70,
  },
  {
    title: 'QZ-004 3-chloro-4-fluoro',
    smiles: 'Fc1ccc(Nc2ncnc3ccccc23)cc1Cl',
    ic50: 85,
    solubility: 60,
  },
  {
    title: 'QZ-005 4-methyl',
    smiles: 'Cc1ccc(Nc2ncnc3ccccc23)cc1',
    ic50: 5600,
    solubility: 150,
  },
  {
    title: 'QZ-006 6,7-dimethoxy',
    smiles: 'COc1cc2ncnc(Nc3ccccc3)c2cc1OC',
    ic50: 900,
    solubility: 120,
  },
  {
    title: 'QZ-007 6,7-dimethoxy 3-bromo',
    smiles: 'COc1cc2ncnc(Nc3cccc(Br)c3)c2cc1OC',
    ic50: 25,
    solubility: 45,
  },
  {
    title: 'QZ-008 6,7-dimethoxy 3-chloro-4-fluoro',
    smiles: 'COc1cc2ncnc(Nc3ccc(F)c(Cl)c3)c2cc1OC',
    ic50: 12,
    solubility: 40,
  },
  {
    title: 'QZ-009 morpholinopropoxy',
    smiles: 'COc1cc2ncnc(Nc3ccc(F)c(Cl)c3)c2cc1OCCCN1CCOCC1',
    ic50: 33,
    solubility: 310,
  },
  {
    title: 'QZ-010 bis-methoxyethoxy 3-ethynyl',
    smiles: 'COCCOc1cc2ncnc(Nc3cccc(C#C)c3)c2cc1OCCOC',
    ic50: 2,
    solubility: 210,
  },
]

const LOTS: ReadonlyArray<{
  compound: number
  fields: Record<string, string | number>
}> = [
  {
    compound: 3,
    fields: {
      lot_number: 'QZ-004-A',
      supplier: 'In-house synthesis',
      amount: '250 mg',
      purity_percent: 98.4,
      received_on: '2026-09-02',
    },
  },
  {
    compound: 7,
    fields: {
      lot_number: 'QZ-008-A',
      supplier: 'In-house synthesis',
      amount: '120 mg',
      purity_percent: 99.1,
      received_on: '2026-09-10',
    },
  },
  {
    compound: 9,
    fields: {
      lot_number: 'QZ-010-A',
      supplier: 'Contract chemistry',
      amount: '1 g',
      purity_percent: 97.6,
      received_on: '2026-09-16',
    },
  },
]

export async function seedDesignCompounds(db: Db): Promise<void> {
  const done = await db.execute(sql`
    select 1 from api.record_models
     where workspace_id = ${PROCESS} and key = ${COMPOUND_STARTER.compound.key} limit 1`)

  if (done.rows.length) return

  const { lot, compound } = COMPOUND_STARTER

  await withDesignClaims(db, GARETH, PROCESS, async (client) => {
    await client.query('begin')

    await client.query(
      'select api.create_starter_model($1,$2,$3,$4,$5::jsonb,false)',
      [
        lot.key,
        lot.name,
        lot.prefix,
        lot.description,
        JSON.stringify(lot.fields),
      ],
    )

    await client.query(
      'select api.create_registry_model($1,$2,$3,$4,$5::jsonb,$6::text[],$7)',
      [
        compound.key,
        compound.name,
        compound.prefix,
        compound.description,
        JSON.stringify(compound.fields),
        [],
        null,
      ],
    )

    await client.query('select api.set_registry_lot_kind($1,$2)', [
      compound.key,
      lot.key,
    ])

    const ids: string[] = []

    for (const c of COMPOUNDS) {
      const molecule = Molecule.fromSmiles(c.smiles)

      const made = await client.query<{ id: string }>(
        'select id from api.create_registry_entry($1,$2,$3,$4::jsonb,true,null)',
        [
          null,
          compound.key,
          c.title,
          JSON.stringify({
            structure: molecule.toMolfile(),
            target: 'EGFR',
            ic50_nm: c.ic50,
            solubility_um: c.solubility,
          }),
        ],
      )

      const id = made.rows.at(0)?.id

      if (!id) throw new Error(`compound not created: ${c.title}`)

      ids.push(id)
    }

    for (const l of LOTS) {
      const parentId = ids.at(l.compound)

      const made = await client.query<{ id: string }>(
        `select id from api.create_model_record($1,$2,$3,'draft','{}'::text[],'{}'::jsonb,$4::jsonb)`,
        [null, lot.key, String(l.fields.lot_number), JSON.stringify(l.fields)],
      )

      const row = made.rows.at(0)

      const parent = await client.query<{ kind: string; identifier: string }>(
        'select kind, identifier from api.records where id = $1',
        [parentId],
      )

      if (!row || !parentId)
        throw new Error(`lot not created: ${l.fields.lot_number}`)

      await client.query(
        `insert into api.record_links
           (source_record_id, target_record_id, target_kind, target_identifier,
            link_type, created_by_user_id, link_metadata)
         values ($1,$2,$3,$4,'general',$5,'{"role":"lot_of"}'::jsonb)
         on conflict do nothing`,
        [
          row.id,
          parentId,
          parent.rows[0]?.kind,
          parent.rows[0]?.identifier,
          GARETH,
        ],
      )
    }

    await client.query('commit')
  })

  // Dated well before the other registry entries, as an older series would be.
  // The Chemistry record panel calls the Python runner, which CI does not run,
  // so the compounds stay out of the newest rows the navigation test opens.
  await db.execute(sql`alter table api.records disable trigger set_updated_at`)

  try {
    await db.execute(sql`
      update api.records
         set created_at = ${new Date('2025-11-03T09:00:00+00:00').toISOString()}::timestamptz,
             updated_at = ${new Date('2025-11-03T09:00:00+00:00').toISOString()}::timestamptz
       where workspace_id = ${PROCESS}
         and kind in (${COMPOUND_STARTER.compound.key}, ${COMPOUND_STARTER.lot.key})`)
  } finally {
    await db.execute(sql`alter table api.records enable trigger set_updated_at`)
  }

  // The Chemistry plugin installs when the app first loads, after the seed, so
  // bind its structure field type and sameness rule directly.
  await db.execute(sql`
    insert into api.field_plugin_types
      (workspace_id, kind, field_name, plugin_key, type_id, created_by_user_id)
    values (${PROCESS}, ${compound.key}, 'structure', ${PLUGIN}, 'structure', ${GARETH})
    on conflict do nothing`)

  await db.execute(sql`
    insert into api.registry_sameness_rules
      (workspace_id, model_key, plugin_item, updated_by_user_id)
    values (${PROCESS}, ${compound.key}, ${`plugin.${PLUGIN}.parent-structure`}, ${GARETH})
    on conflict do nothing`)
}
