import { jwtVerify } from 'jose'
import { z } from 'zod'

import type { NodePgDatabase } from 'drizzle-orm/node-postgres'
import { and, eq } from 'drizzle-orm'

import type * as schema from '#/db/schema'
import { apiCredentials, workspaceMemberships } from '#/db/schema'
import { VALID_SCOPES } from '#/lib/api-credential-scopes'
import { LAB_RPC_SCOPES, LAB_TABLE_ACCESS } from '#/lib/lab-api-schemas'
import type { ProxyPath } from '#/lib/postgrest-path'
import type { Scope } from '#/lib/api-credentials'
import { hmacKey } from '#/lib/hmac-key'

export type Db = NodePgDatabase<typeof schema>

export interface ApiClientClaims {
  workspace_id: string
  credential_id: string
  scopes: Scope[]
  role: 'api_client'
}

export interface PersonalClientClaims {
  workspace_id: string
  credential_id: string
  scopes: Scope[]
  sub: string
  kind: 'personal'
  role: 'authenticated'
}

export type ExternalClaims = ApiClientClaims | PersonalClientClaims

export type ExternalTokenErrorCode =
  'invalid_token' | 'revoked' | 'insufficient_scope'

export class ExternalTokenError extends Error {
  readonly code: ExternalTokenErrorCode
  constructor(code: ExternalTokenErrorCode, message: string) {
    super(message)
    this.name = 'ExternalTokenError'
    this.code = code
  }
}

const tokenClaimsSchema = z.object({
  workspace_id: z.string(),
  credential_id: z.string(),
  scopes: z.array(z.enum(VALID_SCOPES)),
  role: z.enum(['api_client', 'authenticated']),
  kind: z.string().optional(),
  sub: z.string().optional(),
})

export async function verifyApiClientToken(
  token: string,
  secret: string,
): Promise<ExternalClaims> {
  let payload: unknown

  try {
    const { payload: p } = await jwtVerify(
      token,
      await hmacKey(secret, 'verify'),
    )

    payload = p
  } catch {
    throw new ExternalTokenError('invalid_token', 'Invalid bearer token.')
  }

  const decoded = tokenClaimsSchema.safeParse(payload)

  if (!decoded.success) {
    throw new ExternalTokenError('invalid_token', 'Invalid bearer token.')
  }

  const { workspace_id, credential_id, scopes, role, kind, sub } = decoded.data
  const base = { workspace_id, credential_id, scopes }

  if (role === 'api_client') {
    return { ...base, role: 'api_client' }
  }

  if (kind === 'personal' && sub !== undefined) {
    return { ...base, sub, kind: 'personal', role: 'authenticated' }
  }

  throw new ExternalTokenError('invalid_token', 'Invalid bearer token.')
}

export interface TableAccess {
  read: Scope
  write?: Scope
}

interface ExternalTableAccess {
  [table: string]: TableAccess
}

export const EXTERNAL_TABLE_ACCESS: ExternalTableAccess = {
  projects: { read: 'projects:read', write: 'projects:write' },
  member_absences: { read: 'people:read' },
  idp_group_mappings: { read: 'people:read' },
  scim_tokens: { read: 'people:read' },
  scim_groups: { read: 'people:read' },
  scim_group_members: { read: 'people:read' },
  review_cover: { read: 'people:read' },
  folders: { read: 'projects:read' },
  records: { read: 'projects:read', write: 'projects:write' },
  blocks: { read: 'projects:read', write: 'projects:write' },
  record_links: { read: 'projects:read', write: 'projects:write' },
  revisions: { read: 'projects:read' },
  record_field_definitions: { read: 'projects:read' },

  record_models: { read: 'projects:read' },
  datasets: { read: 'datasets:read', write: 'datasets:write' },
  dataset_versions: { read: 'datasets:read' },
  sheet_instances: { read: 'sheets:read' },
  dataset_schema_definitions: { read: 'schema:read' },
  dataset_schema_versions: { read: 'schema:read' },
  dataset_schema_version_fields: { read: 'schema:read' },
  sheet_definitions: { read: 'schema:read' },
  sheet_definition_versions: { read: 'schema:read' },
  notebook_templates: { read: 'templates:read' },
  notebook_template_versions: { read: 'templates:read' },
  webhook_subscriptions: { read: 'webhooks:read' },
  webhook_deliveries: { read: 'webhooks:read' },
  agent_operation_proposals: { read: 'agent_operations:read' },
  agent_operation_events: { read: 'agent_operations:read' },
  agent_workflows: { read: 'agent_operations:read' },
  agent_workflow_steps: { read: 'agent_operations:read' },
  agent_workflow_events: { read: 'agent_operations:read' },

  pipeline_definitions: { read: 'pipelines:read' },
  pipeline_definition_versions: { read: 'pipelines:read' },
  pipeline_runs: { read: 'pipelines:read' },
  pipeline_run_logs: { read: 'pipelines:read' },
  pipeline_run_outputs: { read: 'pipelines:read' },

  saved_searches: { read: 'projects:read' },

  ...LAB_TABLE_ACCESS,

  supplier_models: { read: 'facility:read' },
  instrument_rates: { read: 'facility:read' },
  reagent_order_prices: { read: 'facility:read' },
  scheduled_reports: { read: 'facility:read' },

  signature_timestamps: { read: 'reviews:read' },

  validation_runs: { read: 'admin:read' },

  agent_action_policies: { read: 'admin:read' },
  ai_eval_runs: { read: 'admin:read' },
  ai_eval_results: { read: 'admin:read' },

  lake_tables: { read: 'datasets:read' },
  ontology_annotations: { read: 'schema:read' },
  publication_targets: { read: 'admin:read' },
  publications: { read: 'reviews:read' },
}

interface ExternalRpcScopes {
  [rpc: string]: Scope[]
}

export const EXTERNAL_RPC_SCOPES: ExternalRpcScopes = {
  preview_member_handover: ['people:read'],
  hand_over_member_work: ['people:write'],
  set_member_absence: ['people:write'],
  cancel_member_absence: ['people:write'],
  set_idp_group_mapping: ['people:write'],
  remove_idp_group_mapping: ['people:write'],
  adopt_group_roles: ['people:write'],

  revoke_scim_token: ['people:write'],
  directory_sync_status: ['people:read'],

  event_stream_page: ['admin:read'],
  timestamp_settings: ['admin:read'],
  set_timestamp_settings: ['admin:write'],
  request_signature_timestamp: ['admin:write'],
  workspace_signing_key: ['reviews:read'],

  lake_settings: ['admin:read'],
  set_lake_settings: ['admin:write'],
  request_lake_refresh: ['admin:write'],
  list_lake_credentials: ['admin:read'],
  revoke_lake_credential: ['admin:write'],

  ontology_settings: ['admin:read'],
  set_ontology_settings: ['admin:write'],
  link_ontology_term: ['schema:write'],
  unlink_ontology_term: ['schema:write'],
  save_publication_target: ['admin:write'],
  delete_publication_target: ['admin:write'],
  request_publication: ['projects:write'],
  discard_publication: ['projects:write'],
  retry_publication: ['projects:write'],

  create_project: ['projects:write'],
  create_record: ['projects:write'],
  create_record_with_blocks: ['projects:write'],
  update_block_payload: ['projects:write'],
  move_block: ['projects:write'],
  archive_record: ['projects:write'],
  restore_record: ['projects:write'],
  create_record_link: ['projects:write'],
  insert_block: ['projects:write'],
  delete_block: ['projects:write'],
  transition_record_status: ['projects:write'],
  instantiate_template: ['projects:write'],

  query_dataset_rows: ['datasets:read'],
  query_dataset_version_rows: ['datasets:read'],
  query_dataset_version_transfer: ['datasets:read', 'schema:read'],
  validate_dataset_row_batch: ['datasets:write'],
  commit_dataset_row_batch: ['datasets:write'],
  snapshot_dataset: ['datasets:write'],
  archive_dataset: ['datasets:write'],
  restore_dataset: ['datasets:write'],

  query_sheet_instance_rows: ['sheets:read'],
  read_sheet_instance_calculation_results: ['sheets:read'],
  resolve_sheet_instance_row_identity: ['sheets:read'],
  preview_sheet_instance_composition_adoption: ['sheets:read'],
  preview_sheet_materialization: ['sheets:read'],
  preview_sheet_instance_definition_upgrade: ['sheets:read'],
  create_sheet_instance: ['sheets:write'],
  create_sheet_instance_from_definition: ['sheets:write'],
  update_sheet_instance: ['sheets:write'],
  archive_sheet_instance: ['sheets:write'],
  restore_sheet_instance: ['sheets:write'],
  duplicate_sheet_instance: ['sheets:write'],
  mutate_sheet_instance_local_state: ['sheets:write'],
  mutate_sheet_instance_calculations: ['sheets:write'],
  insert_sheet_instance_block: ['sheets:write'],
  duplicate_sheet_instance_block: ['sheets:write'],
  apply_sheet_instance_composition_adoption: ['sheets:write'],
  materialize_sheet_instance: ['sheets:write'],
  apply_sheet_instance_definition_upgrade: ['sheets:write'],
  validate_sheet_record_batch: ['sheets:write'],

  search: ['projects:read'],

  semantic_search: ['projects:read'],
  similar_work: ['projects:read'],
  semantic_search_settings: ['projects:read'],
  run_saved_search: ['projects:read'],

  save_search: ['projects:write'],
  update_saved_search: ['projects:write'],
  delete_saved_search: ['projects:write'],
  search_sheet_records: ['models:read'],
  update_record_custom_fields: ['models:write'],
  create_and_link_sheet_record: ['models:write'],
  commit_sheet_record_batch: ['models:write'],

  preview_submission_digest: ['reviews:read'],

  instantiate_notebook_template_version: ['templates:write'],
  preview_notebook_template_upgrade: ['templates:read'],
  apply_notebook_template_upgrade: ['templates:write'],

  create_webhook_subscription: ['webhooks:write'],
  update_webhook_subscription: ['webhooks:write'],
  delete_webhook_subscription: ['webhooks:write'],
  rotate_webhook_secret: ['webhooks:write'],
  list_webhook_deliveries: ['webhooks:read'],
  replay_webhook_delivery: ['webhooks:write'],
  replay_webhook_deliveries: ['webhooks:write'],
  get_webhook_endpoint_health: ['webhooks:read'],

  propose_agent_operation: ['agent_operations:write'],
  create_agent_workflow: ['agent_operations:write'],
  advance_agent_workflow: ['agent_operations:write'],
  report_agent_workflow_usage: ['agent_operations:write'],
  cancel_agent_workflow: ['agent_operations:write'],

  report_spend_lines: ['facility:read'],
  report_usage_lines: ['facility:read'],
  report_project_status: ['facility:read'],
  set_model_supplier_list: ['facility:write'],
  create_supplier_model: ['facility:write'],
  mark_reagent_ordered: ['facility:write'],
  set_reagent_order_price: ['facility:write'],
  set_instrument_rate: ['facility:write'],
  save_scheduled_report: ['facility:write'],
  set_scheduled_report_active: ['facility:write'],
  delete_scheduled_report: ['facility:write'],
  send_scheduled_report_now: ['facility:write'],

  create_pipeline_definition_version: ['pipelines:write'],
  update_pipeline_definition_version_draft: ['pipelines:write'],

  ...LAB_RPC_SCOPES,
}

const READ_METHODS = new Set(['GET', 'HEAD'])

function denyUnknown(): never {
  throw new ExternalTokenError(
    'insufficient_scope',
    'External credentials cannot access this resource.',
  )
}

export function requiredScopes(method: string, path: ProxyPath): Scope[] {
  if (path.kind === 'rpc') {
    if (!Object.hasOwn(EXTERNAL_RPC_SCOPES, path.resource)) denyUnknown()

    return EXTERNAL_RPC_SCOPES[path.resource]
  }

  if (!Object.hasOwn(EXTERNAL_TABLE_ACCESS, path.resource)) denyUnknown()
  const access = EXTERNAL_TABLE_ACCESS[path.resource]

  if (READ_METHODS.has(method)) return [access.read]

  if (!access.write) denyUnknown()

  return [access.write]
}

export function hasScope(scopes: Scope[], required: Scope): boolean {
  return scopes.includes(required)
}

export async function resolveExternalToken(
  db: Db,
  token: string,
  secret: string,
  method: string,
  path: ProxyPath,
): Promise<{ workspaceId: string }> {
  const claims = await verifyExternalCredential(db, token, secret)

  const required = requiredScopes(method, path)

  for (const scope of required) {
    if (!hasScope(claims.scopes, scope)) {
      throw new ExternalTokenError(
        'insufficient_scope',
        `Credential lacks scope: ${scope}`,
      )
    }
  }

  return { workspaceId: claims.workspace_id }
}

export async function verifyExternalCredential(
  db: Db,
  token: string,
  secret: string,
): Promise<ExternalClaims> {
  const claims = await verifyApiClientToken(token, secret)

  const row = await db.query.apiCredentials.findFirst({
    where: eq(apiCredentials.id, claims.credential_id),
  })

  if (!row || row.revokedAt) {
    throw new ExternalTokenError('revoked', 'Credential has been revoked.')
  }

  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) {
    throw new ExternalTokenError('revoked', 'Credential has expired.')
  }

  if (row.workspaceId !== claims.workspace_id) {
    throw new ExternalTokenError('invalid_token', 'Invalid bearer token.')
  }

  // SAFETY: `kind` is NOT NULL DEFAULT 'service' with

  const kind = row.kind as 'service' | 'personal'

  if (kind === 'personal') {
    if (claims.role !== 'authenticated' || claims.sub !== row.createdByUserId) {
      throw new ExternalTokenError('invalid_token', 'Invalid bearer token.')
    }

    const membership = await db.query.workspaceMemberships.findFirst({
      where: and(
        eq(workspaceMemberships.userId, row.createdByUserId),
        eq(workspaceMemberships.workspaceId, row.workspaceId),
      ),
    })

    if (!membership || membership.suspendedAt) {
      throw new ExternalTokenError(
        'revoked',
        'Credential is not currently usable.',
      )
    }
  } else if (claims.role !== 'api_client') {
    throw new ExternalTokenError('invalid_token', 'Invalid bearer token.')
  }

  return claims
}

export function readBearerToken(headers: Headers): string | null {
  const header = headers.get('authorization')

  if (!header) return null
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())

  return match ? match[1] : null
}
