/** Each check in plain words, for the checks themselves and the requirements that name them. */
export const CHECK_TITLES = {
  'iq.migrations': 'Database schema matches the release',
  'iq.database': 'Database version',
  'iq.roles': 'Database roles are in place',
  'iq.postgrest': 'Data service responds',
  'iq.clock': 'Server clock agrees with the database',
  'iq.address': 'Served over an encrypted connection',
  'oq.regulated_settings': 'Regulated-lab settings are on',
  'oq.session_idle': 'Idle sessions end after the regulated-lab window',
  'oq.audit_chain': 'Audit trail is intact',
  'oq.signed_revisions': 'Signed revisions are unchanged',
  'oq.audit_immutable': 'Audit entries cannot be changed',
  'oq.signature_immutable': 'Signatures cannot be changed',
  'oq.workspace_isolation': 'A stranger sees none of the workspace’s data',
  'oq.timestamps': 'Trusted timestamps are present and readable',
  'oq.export_key': 'Export signing key works',
} as const

export type CheckId = keyof typeof CHECK_TITLES
