import { describe, expect, it } from 'vitest'

import { DataClientError } from '#/lib/data-client'

import { editStudyDescription } from './study-data'
import type { Study, StudyEdit } from './study-data'

function study(metadataVersion: number): Study {
  return {
    id: 'study-1',
    workspaceId: 'ws',
    identifier: 'STU-1',
    title: 'Stability',
    status: 'active',
    metadataVersion,
    updatedAt: '2026-12-01T00:00:00Z',
    createdByUserId: 'user',
    archivedAt: null,
    description: 'Does it hold',
    startsOn: null,
    endsOn: null,
    planVersion: 1,
  }
}

/** A study that is at version 3 in the database, whatever the page was told. */
function database(refuse: Error | null) {
  const saved: { version: number; edit: StudyEdit }[] = []

  return {
    saved,
    edit: (from: Study, edit: StudyEdit) => {
      if (refuse && from.metadataVersion !== 3) return Promise.reject(refuse)
      saved.push({ version: from.metadataVersion, edit })

      return Promise.resolve()
    },
    fetch: () => Promise.resolve(study(3)),
  }
}

describe('editStudyDescription', () => {
  it('saves over the study as it is now when Undo arrives before the page has the new version', async () => {
    const db = database(
      new DataClientError('conflict', 'metadata version mismatch', 409),
    )

    await editStudyDescription(study(2), 'Does it hold', db)

    expect(db.saved).toEqual([
      { version: 3, edit: { description: 'Does it hold' } },
    ])
  })

  it('does not hide any other failure', async () => {
    const db = database(new DataClientError('42501', 'permission denied', 403))

    await expect(editStudyDescription(study(2), 'Nope', db)).rejects.toThrow(
      'permission denied',
    )
    expect(db.saved).toEqual([])
  })
})
