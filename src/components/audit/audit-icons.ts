import type { IconName } from '#/components/icons'

export interface AuditIconVocabulary {
  readonly [name: string]: IconName | undefined
}

export const AUDIT_OPERATION_ICONS: AuditIconVocabulary = {
  create: 'gitCommit',
  update: 'history',
  move: 'arrowRightLeft',
  delete: 'fileWarning',
  archive: 'archive',
  restore: 'archiveRestore',
  link: 'link',
  unlink: 'link',
  quarantine: 'fileWarning',
  resolve: 'history',
  reopen: 'history',
  lock: 'lock',
  amend: 'gitCommit',
  revoke: 'key',
}

export const AUDIT_ENTITY_ICONS: AuditIconVocabulary = {
  record: 'protocol',
  file: 'protocol',
  folder: 'folderTree',
  dataset: 'database',
  dataset_version: 'database',
  sheet_instance: 'table',
  sheet_definition: 'template',
  sheet_definition_version: 'template',
  notebook_template: 'template',
  notebook_template_version: 'template',
  review_submission: 'table',
  review_decision: 'table',
  signature: 'edit',
  api_credential: 'key',
  comment: 'comment',
}

export const AUDIT_DECISION_ICONS: AuditIconVocabulary = {
  approve: 'checkCircle',
  reject: 'xCircle',
  request_changes: 'undo',
  withdraw: 'undo',
}

export const AUDIT_TYPE_ICONS: AuditIconVocabulary = {
  created: 'flask',
  uploaded: 'upload',
  'review-requested': 'fileCheck',
  'review-started': 'userCheck',
}
