import { describe, expect, it } from 'vitest'

import { projectActivityEntry } from './project-activity'
import type { ProjectActivityEvent } from './project-data'

function grant(currentAccessName: string | null): ProjectActivityEvent {
  return {
    id: 'e-1',
    sequence: 1,
    entityType: 'project_access',
    entityUuid: 'a-1',
    operation: 'create',
    recordId: null,
    projectId: 'p-1',
    actorUserId: 'u-1',
    actorName: null,
    actorCredentialId: null,
    clientId: null,
    payload: {},
    createdAt: '2026-11-29T10:00:00Z',
    currentActorName: 'Gareth P.',
    currentAccessName,
    currentRecord: null,
  }
}

describe('a project access grant in recent activity', () => {
  it('names who got access', () => {
    expect(projectActivityEntry(grant('Priya S.')).title).toBe(
      'Gave Priya S. access to this project',
    )
  })

  it('falls back to the plain sentence when the grant went to a group', () => {
    expect(projectActivityEntry(grant(null)).title).toBe(
      'Gave access to a project',
    )
  })
})
