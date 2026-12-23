import { describe, expect, it } from 'vitest'

import {
  activeTerms,
  describeFieldMeaning,
  readFieldMeanings,
} from './field-meaning'
import type { FieldMeaning } from './field-meaning'
import type { DataClient } from './data-client'

const base: FieldMeaning = {
  source: 'model',
  sourceId: 'sample',
  sourceLabel: 'Sample',
  fieldKey: 'titre',
  fieldId: null,
  label: 'Titre',
  description: null,
  logicalType: 'decimal',
  unit: null,
  termList: null,
  terms: [],
  ontology: [],
}

describe('field meaning', () => {
  it('says nothing for a field with no meaning yet', () => {
    expect(describeFieldMeaning(base)).toBe('')
  })

  it('puts description, unit with UCUM code, list and linked terms in one line', () => {
    expect(
      describeFieldMeaning({
        ...base,
        description: 'Viral genomes per mL.',
        unit: { text: 'µg/mL', ucum: 'ug/mL', quantity: null },
        termList: { id: 'x', key: 'species', label: 'Species' },
        ontology: [
          {
            ontology: 'ncbitaxon',
            iri: 'http://purl.obolibrary.org/obo/NCBITaxon_9606',
            label: 'Homo sapiens',
            shortForm: null,
          },
        ],
      }),
    ).toBe(
      'Viral genomes per mL. Unit: µg/mL (UCUM ug/mL). Choices: Species. Means: Homo sapiens (http://purl.obolibrary.org/obo/NCBITaxon_9606).',
    )
  })

  it('keeps a unit without a UCUM code readable', () => {
    expect(
      describeFieldMeaning({
        ...base,
        unit: { text: 'vg/mL', ucum: null, quantity: null },
      }),
    ).toBe('Unit: vg/mL.')
  })

  it('offers only active terms', () => {
    const term = {
      id: null,
      key: 'a',
      label: 'A',
      description: null,
      ontology: null,
      shortForm: null,
      iri: null,
      ontologyLabel: null,
    }

    expect(
      activeTerms({
        ...base,
        terms: [
          { ...term, lifecycle: 'active' },
          { ...term, key: 'b', lifecycle: 'retired' },
        ],
      }).map((t) => t.key),
    ).toEqual(['a'])
  })

  it('drops items it cannot read instead of failing the whole list', async () => {
    const client: Pick<DataClient, 'rpc'> = {
      rpc: <T>() =>
        // SAFETY: the test answers with the raw wire shape the reader checks.
        Promise.resolve<unknown>([
          {
            source: 'model',
            sourceId: 's',
            sourceLabel: 'S',
            fieldKey: 'k',
            label: 'K',
            logicalType: 'text',
          },
          { nonsense: true },
        ]) as Promise<T>,
    }

    const meanings = await readFieldMeanings(client, 'ws')

    expect(meanings).toHaveLength(1)
    expect(meanings[0]?.terms).toEqual([])
  })
})
