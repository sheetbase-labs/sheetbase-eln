import { describe, expect, it } from 'vitest'

import {
  dataFormatFromAccept,
  recordAddress,
  recordIdFromAddressPath,
} from './record-address'
import { buildRecordDocument, deletedRecordDocument } from './record-document'
import type { FieldMeaning } from './field-meaning'

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e'
const OTHER = '7c9e6679-7425-40de-944b-e07fc1f90ae7'

describe('record address', () => {
  it('is built from the id alone, whatever the title', () => {
    expect(recordAddress('https://lab.example/', ID.toUpperCase())).toBe(
      `https://lab.example/records/${ID}`,
    )
  })

  it('reads only an exact record path', () => {
    expect(recordIdFromAddressPath(`/records/${ID}`)).toBe(ID)
    expect(recordIdFromAddressPath(`/records/${ID}/`)).toBe(ID)
    expect(recordIdFromAddressPath(`/records/${ID}/notebook`)).toBeNull()
    expect(recordIdFromAddressPath('/records/EXP-1')).toBeNull()
  })

  it('keeps the page for a browser and gives data to a tool that asks', () => {
    expect(dataFormatFromAccept(null)).toBeNull()
    expect(dataFormatFromAccept('*/*')).toBeNull()
    expect(
      dataFormatFromAccept('text/html,application/xhtml+xml,*/*;q=0.8'),
    ).toBeNull()
    expect(dataFormatFromAccept('application/json')).toBe('json')
    expect(dataFormatFromAccept('application/ld+json')).toBe('jsonld')
    expect(dataFormatFromAccept('application/ld+json, text/html;q=0.5')).toBe(
      'jsonld',
    )
    expect(dataFormatFromAccept('text/html;q=0.5, application/json')).toBe(
      'json',
    )
  })
})

const meaning = (patch: Partial<FieldMeaning>): FieldMeaning => ({
  source: 'model',
  sourceId: 'sample',
  sourceLabel: 'Sample',
  fieldKey: 'x',
  fieldId: null,
  label: 'X',
  description: null,
  logicalType: 'text',
  unit: null,
  termList: null,
  terms: [],
  ontology: [],
  ...patch,
})

describe('record document', () => {
  const record = {
    id: ID,
    identifier: 'SMP-0001',
    title: 'Liver lysate',
    kind: 'sample',
    status: 'active',
    tags: [],
    custom_fields: { volume: 5, tissue: 'liver', parent: OTHER, note: 'x' },
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-02T00:00:00Z',
    archived_at: '2026-12-03T00:00:00Z',
  }

  const meanings = [
    meaning({
      fieldKey: 'volume',
      label: 'Volume',
      unit: { text: 'mL', ucum: 'mL', quantity: 'volume' },
    }),
    meaning({
      fieldKey: 'tissue',
      logicalType: 'category',
      terms: [
        {
          id: null,
          key: 'liver',
          label: 'Liver',
          description: null,
          lifecycle: 'active',
          ontology: 'UBERON',
          shortForm: 'UBERON_0002107',
          iri: 'http://purl.obolibrary.org/obo/UBERON_0002107',
          ontologyLabel: 'liver',
        },
      ],
    }),
    meaning({ fieldKey: 'parent', logicalType: 'reference' }),
    meaning({ fieldKey: 'other', sourceId: 'material' }),
  ]

  it('carries units, terms and links to other records as addresses', () => {
    const doc = buildRecordDocument({
      publicUrl: 'https://lab.example',
      format: 'json',
      record,
      meanings,
      links: [
        {
          link_type: 'follows',
          target_kind: 'sample',
          target_identifier: 'SMP-0002',
          target_record_id: OTHER,
        },
        {
          link_type: 'general',
          target_kind: 'dataset',
          target_identifier: 'DS-1',
          target_record_id: null,
        },
      ],
    })

    expect(doc.address).toBe(`https://lab.example/records/${ID}`)
    expect(doc.archived).toBe(true)
    expect(doc).not.toHaveProperty('@context')
    expect(doc.fields).toEqual([
      {
        key: 'volume',
        label: 'Volume',
        value: 5,
        unit: { text: 'mL', ucum: 'mL' },
      },
      {
        key: 'tissue',
        label: 'X',
        value: 'liver',
        term: {
          key: 'liver',
          label: 'Liver',
          iri: 'http://purl.obolibrary.org/obo/UBERON_0002107',
          ontology: 'UBERON',
        },
      },
      {
        key: 'parent',
        label: 'X',
        value: OTHER,
        address: `https://lab.example/records/${OTHER}`,
      },
    ])
    expect(doc.links).toEqual([
      {
        type: 'follows',
        kind: 'sample',
        identifier: 'SMP-0002',
        address: `https://lab.example/records/${OTHER}`,
      },
      { type: 'general', kind: 'dataset', identifier: 'DS-1', address: null },
    ])
  })

  it('is JSON-LD with its address as @id', () => {
    const doc = buildRecordDocument({
      publicUrl: 'https://lab.example',
      format: 'jsonld',
      record,
      meanings: [],
      links: [],
    })

    expect('@id' in doc && doc['@id']).toBe(`https://lab.example/records/${ID}`)
    expect(doc).toHaveProperty('@context')
  })

  it('says nothing but the address and that a deleted record is deleted', () => {
    expect(
      deletedRecordDocument('https://lab.example', ID, '2026-12-04T00:00:00Z'),
    ).toEqual({
      address: `https://lab.example/records/${ID}`,
      id: ID,
      status: 'deleted',
      deletedAt: '2026-12-04T00:00:00Z',
    })
  })
})
