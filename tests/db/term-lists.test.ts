import type { Client } from 'pg'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { prepareTestDatabase, setActorJwt } from './helpers'

const WS = '15000000-0000-4000-8000-0000000000b1'
const OWNER = 'terms-owner'
const MEMBER = 'terms-member'

let migrator: Client
let asRole: (role: 'authenticator') => Promise<Client>
const clients: Client[] = []

async function actor(user: string) {
  const client = await asRole('authenticator')

  clients.push(client)
  await client.query('set role authenticated')
  await setActorJwt(client, user, WS)

  return client
}

beforeAll(async () => {
  ;({ migrator, asRole } = await prepareTestDatabase())
  for (const [id, role] of [
    [OWNER, 'owner'],
    [MEMBER, 'viewer'],
  ]) {
    await migrator.query(
      `insert into internal."user"(id,name,email,"emailVerified") values ($1,$1,$2,true)`,
      [id, `${id}@test.invalid`],
    )
    if (id === OWNER)
      await migrator.query(
        `insert into api.workspaces(id,slug,name) values ($1,'terms','Terms')`,
        [WS],
      )
    await migrator.query(
      `insert into api.workspace_memberships(workspace_id,user_id,role) values ($1,$2,$3)`,
      [WS, id, role],
    )
  }
})

afterAll(async () => {
  await Promise.all(clients.map((client) => client.end()))
  await migrator?.end()
})

describe('shared term lists', () => {
  it('lets an editor build a list and link terms to public terms', async () => {
    const owner = await actor(OWNER)

    const list = (
      await owner.query(
        `select * from api.create_term_list('species','Species','Where the sample came from')`,
      )
    ).rows[0]

    expect(list.key).toBe('species')
    expect(list.lifecycle).toBe('active')

    const human = (
      await owner.query(
        `select * from api.add_term($1,'human','Human',null,'NCBITaxon','NCBITaxon_9606','http://purl.obolibrary.org/obo/NCBITaxon_9606','Homo sapiens')`,
        [list.id],
      )
    ).rows[0]

    const mouse = (
      await owner.query(`select * from api.add_term($1,'mouse','Mouse')`, [
        list.id,
      ])
    ).rows[0]

    expect(human.ontology).toBe('ncbitaxon')
    expect(human.display_order).toBe(0)
    expect(mouse.display_order).toBe(1)
    expect(mouse.iri).toBeNull()

    const linked = (
      await owner.query(
        `select * from api.update_term($1,null,null,null,'ncbitaxon',null,'http://purl.obolibrary.org/obo/NCBITaxon_10090','Mus musculus')`,
        [mouse.id],
      )
    ).rows[0]

    expect(linked.short_form).toBeNull()
    expect(linked.ontology_label).toBe('Mus musculus')

    const cleared = (
      await owner.query(
        `select * from api.update_term($1,'Mouse (lab)',null,null,null,null,null,null,true)`,
        [mouse.id],
      )
    ).rows[0]

    expect(cleared.label).toBe('Mouse (lab)')
    expect(cleared.iri).toBeNull()
    expect(cleared.ontology).toBeNull()
  })

  it('keeps retired terms, refuses a half link and a duplicate key', async () => {
    const owner = await actor(OWNER)

    const list = (
      await owner.query(`select * from api.create_term_list('tissue','Tissue')`)
    ).rows[0]

    const t = (
      await owner.query(`select * from api.add_term($1,'liver','Liver')`, [
        list.id,
      ])
    ).rows[0]

    await expect(
      owner.query(`select * from api.add_term($1,'liver','Again')`, [list.id]),
    ).rejects.toThrow()
    await expect(
      owner.query(
        `select * from api.add_term($1,'lung','Lung',null,'uberon')`,
        [list.id],
      ),
    ).rejects.toThrow(/both its source/)

    const retired = (
      await owner.query(`select * from api.set_term_retired($1)`, [t.id])
    ).rows[0]

    expect(retired.lifecycle).toBe('retired')
    expect(
      (
        await owner.query(`select * from api.set_term_retired($1,false)`, [
          t.id,
        ])
      ).rows[0].lifecycle,
    ).toBe('active')
    expect(
      (
        await owner.query(`select * from api.set_term_list_archived($1)`, [
          list.id,
        ])
      ).rows[0].lifecycle,
    ).toBe('archived')
    expect(
      (
        await owner.query(
          `select * from api.set_term_list_archived($1,false)`,
          [list.id],
        )
      ).rows[0].lifecycle,
    ).toBe('active')
  })

  it('lets members read lists but not change them', async () => {
    const member = await actor(MEMBER)

    expect(
      (await member.query(`select key from api.term_lists order by key`)).rows
        .length,
    ).toBeGreaterThan(0)
    await expect(
      member.query(`select * from api.create_term_list('nope','Nope')`),
    ).rejects.toThrow(/capability required/)
  })

  it('reads what a field means, with the terms of its shared list', async () => {
    const owner = await actor(OWNER)

    const list = (
      await migrator.query(
        `select id from api.term_lists where workspace_id=$1 and key='species'`,
        [WS],
      )
    ).rows[0]

    await migrator.query(
      `insert into api.record_field_definitions(workspace_id,kind,field_name,label,description,logical_type,nullable,category_source,section,display_order,created_by_user_id,lifecycle)
       values ($1,'sample','species','Species','Where it came from','category',true,$2::jsonb,'main',1,'terms-owner','active'),
              ($1,'sample','conc','Concentration',null,'decimal',true,null,'main',2,'terms-owner','active')`,
      [WS, JSON.stringify({ kind: 'vocabulary', vocabularyId: list.id })],
    )
    await migrator.query(
      `update api.record_field_definitions set unit='{"symbol":"µg/mL"}'::jsonb where workspace_id=$1 and field_name='conc'`,
      [WS],
    )

    await owner.query('begin')
    await setActorJwt(owner, OWNER, WS)

    const meanings = (
      await owner.query(`select api.list_field_meanings($1) as m`, [WS])
    ).rows[0].m as {
      fieldKey: string
      description: string | null
      unit: { text: string; ucum: string | null } | null
      termList: { key: string } | null
      terms: { key: string; ontology: string | null }[]
    }[]

    await owner.query('commit')

    const species = meanings.find((m) => m.fieldKey === 'species')
    const conc = meanings.find((m) => m.fieldKey === 'conc')

    expect(species?.description).toBe('Where it came from')
    expect(species?.termList?.key).toBe('species')
    expect(species?.terms.map((t) => t.key)).toEqual(['human', 'mouse'])
    expect(species?.terms[0]?.ontology).toBe('ncbitaxon')
    expect(conc?.unit).toEqual({ text: 'µg/mL', ucum: 'ug/mL', quantity: null })
    expect(conc?.termList).toBeNull()
  })

  it('moves a field’s own choices to a list without losing a stored value', async () => {
    const owner = await actor(OWNER)

    const field = (
      await migrator.query(
        `insert into api.record_field_definitions(workspace_id,kind,field_name,label,logical_type,nullable,section,display_order,created_by_user_id,lifecycle)
         values ($1,'sample','cell_line','Cell line','category',true,'main',3,'terms-owner','active') returning id`,
        [WS],
      )
    ).rows[0]

    for (const [i, key] of ['hek293', 'cho_k1', 'sf9'].entries())
      await migrator.query(
        `insert into api.model_field_options(definition_id,key,label,display_order) values ($1,$2,$3,$4)`,
        [field.id, key, key.toUpperCase(), i + 1],
      )

    const list = (
      await owner.query(
        `select * from api.create_term_list_from_options($1,'cell-lines','Cell lines')`,
        [field.id],
      )
    ).rows[0]

    const terms = (
      await migrator.query(
        `select key,label,display_order from api.term_list_terms where term_list_id=$1 order by display_order`,
        [list.id],
      )
    ).rows

    expect(terms.map((t) => t.key)).toEqual(['hek293', 'cho_k1', 'sf9'])

    const options = async () =>
      (
        await migrator.query(
          `select key,label,lifecycle,display_order from api.model_field_options where definition_id=$1 order by display_order,key`,
          [field.id],
        )
      ).rows as { key: string; label: string; lifecycle: string }[]

    // The field starts to use the list: nothing it held is lost or changed.
    await migrator.query(
      `update api.record_field_definitions set category_source=$2::jsonb where id=$1`,
      [field.id, JSON.stringify({ kind: 'vocabulary', vocabularyId: list.id })],
    )
    expect((await options()).map((o) => o.key)).toEqual([
      'hek293',
      'cho_k1',
      'sf9',
    ])
    expect((await options()).every((o) => o.lifecycle === 'active')).toBe(true)

    // The list changes and the field follows.
    await owner.query(`select * from api.add_term($1,'vero','Vero')`, [list.id])
    const hek = (
      await migrator.query(
        `select id from api.term_list_terms where term_list_id=$1 and key='hek293'`,
        [list.id],
      )
    ).rows[0].id

    await owner.query(`select * from api.update_term($1,'HEK-293 (human)')`, [
      hek,
    ])

    const afterEdit = await options()

    expect(afterEdit.map((o) => o.key)).toContain('vero')
    expect(afterEdit.find((o) => o.key === 'hek293')?.label).toBe(
      'HEK-293 (human)',
    )

    const sf9 = (
      await migrator.query(
        `select id from api.term_list_terms where term_list_id=$1 and key='sf9'`,
        [list.id],
      )
    ).rows[0].id

    await owner.query(`select * from api.set_term_retired($1)`, [sf9])
    expect((await options()).find((o) => o.key === 'sf9')?.lifecycle).toBe(
      'retired',
    )
    await owner.query(`select * from api.set_term_retired($1,false)`, [sf9])
    expect((await options()).find((o) => o.key === 'sf9')?.lifecycle).toBe(
      'active',
    )

    // A choice the list lacks is retired, never deleted.
    await migrator.query(
      `insert into api.model_field_options(definition_id,key,label,display_order) values ($1,'legacy','Legacy',9)`,
      [field.id],
    )
    await migrator.query(
      `update api.record_field_definitions set category_source=$2::jsonb where id=$1`,
      [field.id, JSON.stringify({ kind: 'vocabulary', vocabularyId: list.id })],
    )
    expect((await options()).find((o) => o.key === 'legacy')?.lifecycle).toBe(
      'retired',
    )
  })

  it('refuses a field that names a list that does not exist', async () => {
    await expect(
      migrator.query(
        `insert into api.record_field_definitions(workspace_id,kind,field_name,label,logical_type,nullable,category_source,section,display_order,created_by_user_id,lifecycle)
         values ($1,'sample','tissue','Tissue','category',true,$2::jsonb,'main',4,'terms-owner','draft')`,
        [
          WS,
          JSON.stringify({
            kind: 'vocabulary',
            vocabularyId: '00000000-0000-4000-8000-00000000dead',
          }),
        ],
      ),
    ).rejects.toThrow(/unknown shared list/)
  })

  it('lets a lab give the UCUM code of a unit it defines', async () => {
    const owner = await actor(OWNER)

    await owner.query(
      `select api.create_workspace_unit('vial','count',1,'{}',1,'{vial}')`,
    )
    const ucum = (
      await migrator.query(`select internal.lab_unit_ucum($1,'vial') as u`, [
        WS,
      ])
    ).rows[0].u
    const builtIn = (
      await migrator.query(`select internal.lab_unit_ucum($1,'µg/mL') as u`, [
        WS,
      ])
    ).rows[0].u

    expect(ucum).toBe('{vial}')
    expect(builtIn).toBe('ug/mL')
    await expect(
      owner.query(
        `select api.create_workspace_unit('bad','count',1,'{}',1,'has space')`,
      ),
    ).rejects.toThrow()
  })

  it('keeps a shared list on dataset and sheet columns', async () => {
    const owner = await actor(OWNER)
    const list = (
      await migrator.query(
        `select id from api.term_lists where workspace_id=$1 and key='species'`,
        [WS],
      )
    ).rows[0]
    const term = (
      await migrator.query(
        `select id from api.term_list_terms where term_list_id=$1 and key='mouse'`,
        [list.id],
      )
    ).rows[0]
    const category = {
      kind: 'embedded',
      vocabularyId: list.id,
      options: [
        {
          id: term.id,
          key: 'mouse',
          label: 'Mouse',
          lifecycle: 'active',
          displayOrder: 1,
        },
      ],
    }

    await migrator.query(
      `select internal.validate_sheet_field_definition($1::jsonb,'$')`,
      [
        JSON.stringify({
          fieldId: crypto.randomUUID(),
          key: 'species',
          label: 'Species',
          description: null,
          logicalType: 'category',
          nullable: true,
          defaultValue: null,
          cardinality: 'one',
          quantity: null,
          validation: {},
          category,
          relationship: null,
          computation: { mode: 'stored' },
          lifecycle: 'active',
        }),
      ],
    )

    const schema = (
      await owner.query(
        `select api.create_dataset_schema_definition($1,'species_ds','Species dataset',null,$2::jsonb) as r`,
        [
          WS,
          JSON.stringify([
            {
              field_id: crypto.randomUUID(),
              key: 'species',
              label: 'Species',
              logical_type: 'category',
              nullable: true,
              category,
            },
          ]),
        ],
      )
    ).rows[0].r as { schema_version_id: string }
    const stored = (
      await migrator.query(
        `select category from api.dataset_schema_version_fields where schema_version_id=$1`,
        [schema.schema_version_id],
      )
    ).rows[0].category

    expect(stored.vocabularyId).toBe(list.id)
    expect(stored.options[0].id).toBe(term.id)
  })
})
