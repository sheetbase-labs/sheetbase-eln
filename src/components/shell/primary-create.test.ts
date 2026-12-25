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

  it('hides the create button on the import page, which is the create flow', () => {
    expect(primaryCreate('/import').hidden).toBe(true)
    expect(primaryCreate('/import/abc').hidden).toBe(true)
    expect(primaryCreate('/samples').hidden).toBeUndefined()
  })

  it('books an instrument on the schedule, not another experiment', () => {
    expect(primaryCreate('/schedule')).toMatchObject({
      kind: 'booking',
      label: 'Book instrument',
      to: '/schedule',
      search: { new: true },
    })
  })

  it('keeps the kind on a record of that list', () => {
    expect(primaryCreate('/materials/lot-1').kind).toBe('materialLot')
    expect(primaryCreate('/instruments/inst-1').kind).toBe('instrument')
  })

  it('registers another record of the model from a registry record', () => {
    const primary = primaryCreate('/models/antibody/records/rec-1')

    expect(primary.kind).toBe('registry')
    expect(primary.to).toBe('/models/antibody/records/new')
    expect(primaryCreate('/models').kind).toBe('model')
  })

  it('registers another entry of the same registry from the shared record page', () => {
    const primary = primaryCreate('/records/rec-1', {
      kind: 'antibody',
      list: 'registry',
    })

    expect(primary.kind).toBe('registry')
    expect(primary.to).toBe('/models/antibody/records/new')
  })

  it('reports another incident in the same log from an incident', () => {
    expect(
      primaryCreate('/records/rec-1', { kind: 'deviation', list: 'incident' }),
    ).toMatchObject({
      kind: 'incident',
      label: 'Report incident',
      to: '/models/deviation/records/new',
    })
  })

  it('keeps the kind of a study or an experiment on the shared record page', () => {
    expect(primaryCreate('/records/rec-1', { kind: 'study' }).kind).toBe(
      'study',
    )
    expect(primaryCreate('/records/rec-1', { kind: 'experiment' }).kind).toBe(
      'experiment',
    )
    expect(primaryCreate('/records/rec-1', { kind: 'note' }).kind).toBe('menu')
    expect(primaryCreate('/records/rec-1').kind).toBe('menu')
  })

  it('hands a sample on to an experiment prefilled with it', () => {
    const primary = primaryCreate('/experiments/exp-1')

    expect(primary.kind).toBe('experiment')
  })

  it('offers a plain New menu where the page has nothing of its own to create', () => {
    for (const path of [
      '/inbox',
      '/search',
      '/scan',
      '/help/records',
      '/settings/workspace',
      '/plugins/sar/table',
    ])
      expect(primaryCreate(path), path).toMatchObject({
        kind: 'menu',
        label: 'New',
        emphasis: 'quiet',
      })

    expect(primaryCreate('/').kind).toBe('experiment')
  })
})

describe('primaryCreate emphasis', () => {
  it('is the one blue action on a list and on Home', () => {
    expect(primaryCreate('/').emphasis).toBe('primary')
    expect(primaryCreate('/experiments').emphasis).toBe('primary')
    expect(primaryCreate('/datasets').emphasis).toBe('primary')
    expect(primaryCreate('/projects/PRJ-0001/experiments').emphasis).toBe(
      'primary',
    )
  })

  it('steps back to neutral where the page has its own forward action', () => {
    expect(primaryCreate('/experiments/exp-1').emphasis).toBe('quiet')
    expect(primaryCreate('/experiments/new').emphasis).toBe('quiet')
    expect(primaryCreate('/samples/smp-1').emphasis).toBe('quiet')
    expect(primaryCreate('/records/rec-1').emphasis).toBe('quiet')
  })

  it('steps back to neutral on pages with nothing of their own to create', () => {
    expect(primaryCreate('/inbox').emphasis).toBe('quiet')
    expect(primaryCreate('/settings/workspace/general').emphasis).toBe('quiet')
  })

  it('adds what the open settings page adds, in its own words', () => {
    expect(
      primaryCreate('/settings/lab/units', null, 'New unit'),
    ).toMatchObject({ kind: 'setting', label: 'New unit', emphasis: 'primary' })
  })

  it('starts a chat on the agent page and invites people on members', () => {
    expect(primaryCreate('/agent')).toMatchObject({
      kind: 'chat',
      label: 'New chat',
      emphasis: 'primary',
    })
    expect(primaryCreate('/settings/workspace/members')).toMatchObject({
      kind: 'invite',
      label: 'Invite people',
      emphasis: 'primary',
    })
  })
})
