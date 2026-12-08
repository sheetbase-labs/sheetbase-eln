import { describe, expect, it } from 'vitest'

import { t } from '#/copy'

import {
  createErrorMessage,
  usableProjectId,
} from './-new-experiment-form-data'

describe('createErrorMessage', () => {
  it('says what to do when a template’s own contents are refused', () => {
    const refusal = new Error('invalid materials payload')

    expect(createErrorMessage(refusal, true)).toBe(
      t('projects.newExperiment.errors.template'),
    )
  })

  it('leaves other refusals as they were', () => {
    expect(createErrorMessage(new Error('invalid materials payload'))).toBe(
      'invalid materials payload',
    )
    expect(createErrorMessage(new Error('project is archived'), true)).toBe(
      t('projects.newExperiment.errors.archived'),
    )
  })
})

describe('usableProjectId', () => {
  const project = (id: string, updated_at: string) => ({
    id,
    title: id,
    archived_at: null,
    status: 'active',
    updated_at,
  })

  const rows = [
    project('a', '2026-01-01'),
    project('b', '2026-12-01'),
    project('c', '2026-11-01'),
  ]

  it('keeps the project that was chosen or handed over', () => {
    expect(usableProjectId(rows, () => true, rows[2])).toBe('c')
  })

  it('otherwise starts in the project worked on most recently', () => {
    expect(usableProjectId(rows, () => true, undefined)).toBe('b')
  })

  it('skips projects the person cannot create in', () => {
    expect(usableProjectId(rows, (p) => p.id !== 'b', undefined)).toBe('c')
  })

  it('is empty when no project can take a new experiment', () => {
    expect(usableProjectId(rows, () => false, undefined)).toBe('')
  })
})
