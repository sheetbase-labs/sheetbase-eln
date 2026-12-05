import { describe, expect, it } from 'vitest'

import { isWorkspaceStaffRole, isWorkspaceWriterRole } from './workspace-roles'

const writers = [
  'owner',
  'admin',
  'member',
  'steward',
  'scientist',
  'analyst',
  'reviewer',
]

describe('workspace role allowlists', () => {
  it.each(writers)('treats %s as a writer and staff role', (role) => {
    expect(isWorkspaceWriterRole(role)).toBe(true)
    expect(isWorkspaceStaffRole(role)).toBe(true)
  })

  it.each(['viewer', 'client_viewer', '', null, undefined, 'unknown'])(
    'rejects %j as a writer role',
    (role) => {
      expect(isWorkspaceWriterRole(role)).toBe(false)
    },
  )

  it('treats viewer as staff but not a writer', () => {
    expect(isWorkspaceStaffRole('viewer')).toBe(true)
  })

  it.each(['client_viewer', '', null, undefined, 'unknown'])(
    'rejects %j as a staff role',
    (role) => {
      expect(isWorkspaceStaffRole(role)).toBe(false)
    },
  )
})
