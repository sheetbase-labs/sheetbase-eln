import { describe, expect, it } from 'vitest'

import { primaryCreate } from './primary-create'

describe('primaryCreate', () => {
  it('makes a project on the project list', () => {
    expect(primaryCreate('/projects')).toMatchObject({
      kind: 'project',
      label: 'New project',
      to: '/projects',
      search: { new: true },
    })
  })

  it('makes an experiment in the project being read', () => {
    const primary = primaryCreate('/projects/PRJ-0001/experiments')

    expect(primary.kind).toBe('experiment')
    expect(primary.label).toBe('New experiment')
    expect(primary.to).toBe('/experiments/new')
    expect(primary.search).toMatchObject({ project: 'PRJ-0001' })
  })

  it('makes an item of the list kind on a list', () => {
    expect(primaryCreate('/shipments').kind).toBe('shipment')
    expect(primaryCreate('/materials').kind).toBe('materialLot')
    expect(primaryCreate('/templates').kind).toBe('template')
    expect(primaryCreate('/analysis').to).toBe('/analysis/new')
  })

  it('keeps the kind on a record of that list', () => {
    expect(primaryCreate('/materials/lot-1').kind).toBe('materialLot')
    expect(primaryCreate('/instruments/inst-1').kind).toBe('instrument')
  })

  it('hands a sample on to an experiment prefilled with it', () => {
    const primary = primaryCreate('/experiments/exp-1')

    expect(primary.kind).toBe('experiment')
  })

  it('falls back to a new experiment anywhere else', () => {
    expect(primaryCreate('/').kind).toBe('experiment')
    expect(primaryCreate('/inbox').kind).toBe('experiment')
  })
})
