import { Molecule, SSSearcher } from 'openchemlib'
import { describe, expect, it } from 'vitest'

import { COMPOUNDS } from './design-compounds'

describe('demo compounds', () => {
  it('are drawable structures the SAR table can read', () => {
    for (const c of COMPOUNDS) {
      const molfile = Molecule.fromSmiles(c.smiles).toMolfile()

      expect(molfile, c.title).toContain('M  END')
    }
  })

  it('share one quinazoline core, so substructure search has a series to find', () => {
    const core = Molecule.fromSmiles('c1ncnc2ccccc12')

    core.setFragment(true)

    const searcher = new SSSearcher()

    searcher.setFragment(core)

    for (const c of COMPOUNDS) {
      searcher.setMolecule(Molecule.fromSmiles(c.smiles))
      expect(searcher.isFragmentInMolecule(), c.title).toBe(true)
    }
  })

  it('carry a number for the measurement the table shades', () => {
    for (const c of COMPOUNDS) expect(c.ic50).toBeGreaterThan(0)
  })
})
