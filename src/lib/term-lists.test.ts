import { describe, expect, it } from 'vitest'

import {
  EMPTY_TERM_INPUT,
  fetchTermLists,
  keyFromLabel,
  termProblem,
} from './term-lists'
import type { DataClient } from './data-client'

describe('term lists', () => {
  it('makes a stable key from a name', () => {
    expect(keyFromLabel('Cell line')).toBe('cell-line')
    expect(keyFromLabel('  Tissué / organ  ')).toBe('tissue-organ')
  })

  it('needs a key and a name for a new term, and a name to change one', () => {
    expect(termProblem(EMPTY_TERM_INPUT, true)).toBe('key')
    expect(termProblem({ ...EMPTY_TERM_INPUT, key: 'human' }, true)).toBe(
      'label',
    )
    expect(
      termProblem({ ...EMPTY_TERM_INPUT, key: 'human', label: 'Human' }, true),
    ).toBeNull()
    expect(
      termProblem({ ...EMPTY_TERM_INPUT, label: 'Human' }, false),
    ).toBeNull()
  })

  it('takes a public term whole or not at all', () => {
    const base = { ...EMPTY_TERM_INPUT, key: 'human', label: 'Human' }

    expect(termProblem({ ...base, ontology: 'ncbitaxon' }, true)).toBe(
      'publicTermIncomplete',
    )
    expect(termProblem({ ...base, iri: 'http://x.org/a' }, true)).toBe(
      'publicTermIncomplete',
    )
    expect(
      termProblem(
        { ...base, ontology: 'ncbi taxon', iri: 'http://x.org/a' },
        true,
      ),
    ).toBe('publicTermSource')
    expect(
      termProblem({ ...base, ontology: 'ncbitaxon', iri: 'not a link' }, true),
    ).toBe('publicTermIri')
    expect(
      termProblem(
        { ...base, ontology: 'ncbitaxon', iri: 'http://x.org/NCBITaxon_9606' },
        true,
      ),
    ).toBeNull()
  })

  it('reads the lists the server sends and drops what it cannot read', async () => {
    const client: Pick<DataClient, 'rpc'> = {
      rpc: <T>() =>
        // SAFETY: the test answers with the raw wire shape the reader checks.
        Promise.resolve<unknown>([
          { id: 'a', key: 'species', label: 'Species', terms: [] },
          { nonsense: true },
        ]) as Promise<T>,
    }

    const lists = await fetchTermLists(client, 'ws')

    expect(lists).toHaveLength(1)
    expect(lists[0]?.lifecycle).toBe('active')
  })
})
